/**
 * Shared campaign day generation utilities.
 *
 * Used by:
 *  - src/backend-apis/campaign-planner/campaign-generation.ts  (Next.js server action)
 *  - scripts/backfill-campaign-days.ts                         (admin script)
 *
 * No "use server" directive here — this is a plain module importable from both contexts.
 */

import { planCampaignContentMix, campaignFormatPrompt, isTextCardEligible, CampaignContentFormat } from "@/lib/campaign-content-mix";
import { AI } from "@/lib/ai";
import { cleanAIGeneratedText } from "@/lib/clean-ai-text";
import { getRandomInRange } from "@/lib/getRandomInRange";
import { prisma } from "@/lib/prisma";
import { PLATFORM_IDS } from "@/constants/platforms";
import { getProjectPlaceholders } from "@/lib/placeholders";
import { CONNECTED_DATA_GOAL, CUSTOM_TOPICS_GOAL, customTopicPrompt } from "@/lib/campaign-sources";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CampaignDayGenerationProps = {
  projectId: string;
  campaignId: string;
  userId: string;
  day: number;
  prompt: string;
  productRelated: boolean;
  /**
   * Skip the coin balance check and deduction.
   * Set to true for admin/backfill scripts that should not touch user credits.
   */
  skipCoinCheck?: boolean;
  /**
   * Only build and return the assembled AI prompt without calling the AI or
   * writing anything to the database.  Useful for previewing what would be sent.
   */
  dryRun?: boolean;
  /**
   * Skip automatic text-card image generation.
   * Automatically true when dryRun is true.
   */
  skipTextCard?: boolean;
};

export type CampaignDayGenerationResult =
  | { success: false; message: string; insufficientCoins?: boolean }
  | { success: true; dryRunPrompt: string; content?: undefined }
  | { success: true; dryRunPrompt?: undefined; content: Record<string, string> };

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the supporting context needed to enrich the AI prompt:
 * a random Reddit popular-post body and a random content template.
 */
async function resolveSupportingContext(projectId: string) {
  const subredditData = await prisma.projectsSubredditData.findFirst({
    where: { projectId },
  });

  const subredditIndex = getRandomInRange(
    0,
    subredditData?.subreddit.length ? subredditData.subreddit.length - 1 : 0
  );
  const subreddit =
    subredditData?.subreddit[subredditIndex] ||
    subredditData?.subreddit[0] ||
    "";

  const popularPosts = await prisma.subredditPopularPosts.findFirst({
    where: { subreddit },
  });

  let redditPopularPost = "";
  if (popularPosts) {
    const posts = popularPosts.posts as Array<{ body: string }>;
    const randomPost = posts[getRandomInRange(0, posts.length - 1)];
    if (randomPost?.body) {
      redditPopularPost = randomPost.body;
    }
  }

  // Random template — guard against MongoDB date-conversion errors
  const templateLength = await prisma.template.count();
  const randomIndex = Math.floor(Math.random() * (templateLength || 1));

  let randomTemplate: { content: string } | null | undefined;
  try {
    // Generation only needs text. Avoid decoding legacy category/date fields,
    // which can contain values no longer represented by the Prisma schema.
    randomTemplate = await prisma.template.findFirst({ skip: randomIndex, select: { content: true } });
  } catch (dateError: any) {
    if (
      dateError?.code === "P2023" ||
      dateError?.message?.includes("Failed to convert")
    ) {
      console.warn("[campaign-utils] Template date conversion error, falling back to raw query");
      const rawTemplates = (await prisma.$runCommandRaw({
        find: "templates",
        filter: {},
      })) as any;

      const rawData: any[] = rawTemplates.cursor?.firstBatch || [];
      if (rawData.length > 0) {
        const t = rawData[randomIndex % rawData.length];
        randomTemplate = {
          content: t.content,
        };
      }
    } else {
      throw dateError;
    }
  }

  return { redditPopularPost, randomTemplate, subreddit };
}

// ---------------------------------------------------------------------------
// Public utilities
// ---------------------------------------------------------------------------

/**
 * Build the final AI user-prompt string for a campaign day.
 *
 * Appends a placeholder hint so the AI knows to embed destination tokens
 * (e.g. [Website]) that get substituted with real URLs at publish time.
 */
export function buildCampaignPrompt(
  basePrompt: string,
  project: { platformUrls?: unknown }
): string {
  const projectPlaceholders = getProjectPlaceholders(project);
  const placeholderKeys = Object.keys(projectPlaceholders);

  let placeholderHint = "";
  if (placeholderKeys.length > 0) {
    const tokenList = placeholderKeys.map((k) => `[${k}]`).join(", ");
    placeholderHint =
      ` When it feels natural, include one or more of these destination/link tokens in the post: ${tokenList}.` +
      ` Use the token exactly as written (e.g. [Website]) — it will be replaced with the real URL when published.` +
      ` Do NOT invent or use any other placeholder tokens.`;
  }

  return basePrompt ? basePrompt + placeholderHint : placeholderHint;
}

/**
 * Run the full generation pipeline for a single campaign day.
 *
 * This is the single source of truth shared by the Next.js server action and
 * the backfill script, guaranteeing identical behaviour.
 */
export async function runCampaignDayGeneration(
  props: CampaignDayGenerationProps
): Promise<CampaignDayGenerationResult> {
  const {
    projectId,
    campaignId,
    userId,
    day,
    prompt,
    productRelated,
    skipCoinCheck = false,
    dryRun = false,
    skipTextCard = false,
  } = props;

  // --- Load entities ---
  const user = await prisma.user.findFirst({ where: { id: userId } });
  if (!user) return { success: false, message: "User not found" };

  const projectCampaign = await prisma.campaignPlanner.findFirst({
    where: { id: campaignId, projectId },
    include: { chats: true },
  });
  if (!projectCampaign) return { success: false, message: "Campaign not found" };

  if (projectCampaign.goal === CONNECTED_DATA_GOAL) return {success:false,message:"Connected data uses fresh records at publishing time; no AI draft generation."};
  const chatToUpdate = projectCampaign.chats.find(c => c.day === day);
  if (!chatToUpdate) return { success: false, message: `No chat found for day ${day}` };
  const format = (chatToUpdate.contentFormat || planCampaignContentMix(projectCampaign.chats.map(c => c.day), campaignId).get(day) || "regular") as CampaignContentFormat;
  const useMix = projectCampaign.goal !== "Blog News";

  // --- Coin check ---
  // Starter campaigns have free generation; coins are charged at schedule time instead.
  const effectiveSkipCoinCheck = skipCoinCheck || !!projectCampaign.isStarterCampaign;
  if (!effectiveSkipCoinCheck) {
    const requiredCoins = projectCampaign.platforms.length;
    if (user.remainingChatGenerations < requiredCoins) {
      return {
        success: false,
        message: `You need ${requiredCoins} coins to generate chat for ${projectCampaign.platforms.length} platforms.`,
        insufficientCoins: true,
      };
    }
  }

  const project = await prisma.projects.findFirst({ where: { id: projectId } });
  if (!project) return { success: false, message: "Project not found" };

  // --- Resolve platforms (TikTok is video-only — excluded) ---
  const platforms = (
    projectCampaign.platforms.length > 0
      ? projectCampaign.platforms
      : [
          PLATFORM_IDS.X,
          PLATFORM_IDS.FACEBOOK,
          PLATFORM_IDS.LINKEDIN,
          PLATFORM_IDS.INSTAGRAM,
          PLATFORM_IDS.THREADS,
          PLATFORM_IDS.REDDIT,
        ]
  ).filter((p: string) => p !== PLATFORM_IDS.TIKTOK);

  // --- Build prompt with placeholder hint ---
  const isCustom = projectCampaign.goal === CUSTOM_TOPICS_GOAL;
  const userPrompt = isCustom
    ? customTopicPrompt(chatToUpdate.title || "") + "\n" + campaignFormatPrompt(format)
    : buildCampaignPrompt(prompt, project as any) + (useMix ? "\n" + campaignFormatPrompt(format) : "");

  // --- Dry-run: return assembled prompt without calling AI or writing DB ---
  if (dryRun) {
    return { success: true, dryRunPrompt: userPrompt };
  }

  // --- Fetch supporting context ---
  const { redditPopularPost, randomTemplate } =
    isCustom ? {redditPopularPost:"",randomTemplate:null} : await resolveSupportingContext(projectId);

  // Build extraInformation correctly (original code had a spread bug where
  // the template-only branch would overwrite the reddit+template branch)
  const extraInformation: {
    reddit?: { popularPost: string };
    template?: string;
  } = {};
  if (redditPopularPost) extraInformation.reddit = { popularPost: redditPopularPost };
  if (randomTemplate?.content) extraInformation.template = randomTemplate.content;

  // --- Call AI ---
  const ai = new AI();
  const chatFromAI = await ai.generateContent({
    userPrompt,
    projectDescription: project.description,
    projectName: project.name,
    projectId,
    projectRelated: isCustom ? false : productRelated,
    platforms,
    ...(Object.keys(extraInformation).length > 0 ? { extraInformation } : {}),
  });

  if (!chatFromAI) return { success: false, message: "Failed to generate content" };

  // --- Clean content ---
  const cleanedContent: Record<string, string> = {};
  for (const [platform, content] of Object.entries(chatFromAI)) {
    cleanedContent[platform] =
      typeof content === "string" ? cleanAIGeneratedText(content) : content;
  }

  // Reuse the existing renderer and styles. Card opportunities fall back to text
  // when the actual copy is too long, contains links, or rendering fails.
  const mediaUpdate: Record<string, string> = {};
  const cardPlatforms = new Set<string>([PLATFORM_IDS.FACEBOOK, PLATFORM_IDS.X, 'twitter', PLATFORM_IDS.LINKEDIN, PLATFORM_IDS.THREADS]);
  if (!skipTextCard) {
    for (const platform of platforms) {
      const content = cleanedContent[platform];
      const instagram = platform === PLATFORM_IDS.INSTAGRAM;
      const optionalCard = useMix && format === 'text_card' && cardPlatforms.has(platform) && content && isTextCardEligible(content);
      if (!content || (!instagram && !optionalCard)) continue;
      const { generateTextCardImage } = await import('@/backend-apis/text-image/actions');
      const result = await generateTextCardImage({ content, userId, campaignId, day });
      if (result.success && result.mediaKey) mediaUpdate[platform] = result.mediaKey;
      else console.warn('[campaign-utils] Text card unavailable, keeping text:', result.error);
    }
  }

  // --- Persist to DB ---
  const existingMedia = (chatToUpdate.media as Record<string, string>) || {};
  const previousAutomaticCards = (chatToUpdate.automaticCardMedia as Record<string, string>) || {};
  const mergedMedia = { ...existingMedia };
  if (!skipTextCard) {
    // Regeneration must not leave an old card attached to newly changed copy.
    for (const [platform, key] of Object.entries(previousAutomaticCards)) {
      if (mergedMedia[platform] === key) delete mergedMedia[platform];
    }
  }
  Object.assign(mergedMedia, mediaUpdate);

  await prisma.campaignChat.update({
    where: { id: chatToUpdate.id },
    data: {
      ...(useMix ? { contentFormat: format } : {}),
      contents: cleanedContent,
      media: mergedMedia,
      ...(!skipTextCard ? { automaticCardMedia: mediaUpdate } : {}),
      status: "GENERATED",
      referencePostContent: redditPopularPost?.slice(0, 50) || "",
    },
  });

  // --- Deduct coins (only when not bypassed and not a starter campaign) ---
  if (!effectiveSkipCoinCheck) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        remainingChatGenerations: {
          decrement: projectCampaign.platforms.length,
        },
      },
    });
  }

  return { success: true, content: cleanedContent };
}
