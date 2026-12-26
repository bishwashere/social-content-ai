import "server-only";

import { prisma } from "@/lib/prisma";
import { OauthPlatform, Prisma } from "@prisma/client";
import { PLATFORM_IDS } from "@/constants/platforms";
import { INVITED_USER_ROLES } from "@/constants/common";
import { CONNECTED_DATA_GOAL, CUSTOM_TOPICS_GOAL, CONNECTED_DATA_PLATFORMS, REMOTE_JOBS_SOURCE } from "@/lib/campaign-sources";
import { fetchConnectedJobs } from "@/lib/connected-job-source";

// Helper to convert local time in user's selected timezone to UTC
// The user explicitly selects their timezone in the UI, so we have precise information
const convertLocalTimeToUTC = (year: number, month: number, day: number, hour: number, minute: number, tz: string): Date => {
  if (tz === "UTC") {
    return new Date(Date.UTC(year, month, day, hour, minute, 0, 0));
  }
  
  // Step 1: Create a reference UTC date with the desired local time values
  const referenceUTC = new Date(Date.UTC(year, month, day, hour, minute, 0, 0));
  
  // Step 2: Use the user's selected timezone to see what local time this UTC corresponds to
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  
  const parts = formatter.formatToParts(referenceUTC);
  const localTime = {
    year: parseInt(parts.find(p => p.type === 'year')?.value || '0'),
    month: parseInt(parts.find(p => p.type === 'month')?.value || '0') - 1,
    day: parseInt(parts.find(p => p.type === 'day')?.value || '0'),
    hour: parseInt(parts.find(p => p.type === 'hour')?.value || '0'),
    minute: parseInt(parts.find(p => p.type === 'minute')?.value || '0'),
  };
  
  // Step 3: Calculate the timezone offset (difference between desired and displayed time)
  const desiredMs = Date.UTC(year, month, day, hour, minute, 0, 0);
  const displayedMs = Date.UTC(localTime.year, localTime.month, localTime.day, localTime.hour, localTime.minute, 0, 0);
  const timezoneOffsetMs = desiredMs - displayedMs;
  
  // Step 4: Apply the offset to get the correct UTC time
  return new Date(referenceUTC.getTime() + timezoneOffsetMs);
};

export type ScheduleArgs = {
  campaignId: string;
  projectId: string;
  autoPostTime: string;
  timezone?: string;
  platforms: string[];
  userId?: string;
};

export type ScheduleResult = { success: boolean; scheduledCount: number; errors: string[] };
type BlogMetadata = { topics?: string[]; angles?: string[]; webhook?: string; platforms?: string[]; timezone?: string; [key: string]: unknown };

// Validate, reserve starter credits, persist the full queue and enable auto-post
// in one Mongo transaction. A thrown error rolls back every change.
export async function scheduleCampaign(args: ScheduleArgs, blog: boolean): Promise<ScheduleResult> {
  const { campaignId, projectId, autoPostTime, timezone, userId } = args;
  try {
    return await prisma.$transaction(async tx => {
      if (userId) {
        const project = await tx.projects.findFirst({
          where: { id: projectId, OR: [
            { userId },
            { invitedUsers: { some: { userId, role: INVITED_USER_ROLES.EDITOR } } },
          ] },
          select: { id: true },
        });
        if (!project) throw new Error("You do not have permission to schedule this project");
      }
      const campaign = await tx.campaignPlanner.findFirst({
        where: { id: campaignId, projectId },
        include: { chats: true },
      });
      if (!campaign) throw new Error("Campaign not found");
      if (!campaign.startDate) throw new Error("Campaign must have a start date");
      if (blog !== (campaign.goal === "Blog News")) throw new Error("Incorrect scheduling type for this campaign");
      const connected = campaign.goal === CONNECTED_DATA_GOAL;
      const custom = campaign.goal === CUSTOM_TOPICS_GOAL;
      const metadata = campaign.blogNewsMetadata as BlogMetadata | null;
      if (connected) {
        const sourceProject = await tx.projects.findUnique({where:{id:projectId},select:{url:true}});
        let host = "";
        const raw = sourceProject?.url?.trim() || "";
        try { host = new URL(raw.includes("://")?raw:"https://"+raw).hostname.toLowerCase(); } catch {}
        if (!["remoteworkfromanywhere.com","www.remoteworkfromanywhere.com"].includes(host)) throw new Error("The connected jobs feed is available only for the matching RemoteWorkFromAnywhere project.");
        // Verify the fixed source exists before enabling the scheduler.
        // The feed may legitimately have zero listings today.
        try { await fetchConnectedJobs(); } catch { throw new Error("The RemoteWorkFromAnywhere feed is not available yet. No scheduled posts were created."); }
      }
      if (blog && !metadata) throw new Error("Blog News metadata not found");

      const selectedPlatforms = [...new Map(
        (args.platforms.length ? args.platforms : blog ? metadata?.platforms || [] : [])
          .map(platform => [platform === "x" ? "twitter" : platform, platform])
      ).values()];
      if (!selectedPlatforms.length) throw new Error("Please select at least one platform");
      if (connected && selectedPlatforms.some(p=>!CONNECTED_DATA_PLATFORMS.includes(p as any))) throw new Error("The connected jobs feed supports Facebook and LinkedIn only.");
      if ((connected || custom) && selectedPlatforms.some(p=>!campaign.platforms.includes(p))) throw new Error("Choose only platforms originally selected for this campaign.");
      const timezoneToUse = timezone || (blog ? metadata?.timezone : undefined) || "UTC";
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(autoPostTime)) throw new Error("Invalid auto-post time");
      const [hours, minutes] = autoPostTime.split(":").map(Number);
      const now = Date.now();

      // Preserve the existing starter pricing rule; fail before any queue writes.
      const generatedDays = campaign.chats.filter(c => c.status === "GENERATED").length;
      const coinsToCharge = campaign.isStarterCampaign && !connected ? generatedDays * campaign.platforms.length : 0;
      if (campaign.isStarterCampaign && !userId) throw new Error("Sign in to schedule your starter campaign");
      if (coinsToCharge > 0 && userId) {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { remainingChatGenerations: true },
        });
        if (!user || user.remainingChatGenerations < coinsToCharge) {
          throw new Error(`You need ${coinsToCharge} coins to schedule this campaign (${generatedDays} days × ${campaign.platforms.length} platforms). You have ${user?.remainingChatGenerations ?? 0}.`);
        }
      }

      // Validate all eligible future days and platform connections before creating anything.
      const providers = new Map<string, string>();
      if (!blog) {
        for (const platform of selectedPlatforms) {
          const platformName = platform === PLATFORM_IDS.X ? "twitter" : platform;
          const where = { projectId, oauthProvider: { platform: platformName as OauthPlatform } };
          if (connected || custom) {
            const matches = await tx.projectToOAuthProvider.findMany({
              where,select:{oauthProviderId:true,oauthProvider:{select:{expiresAt:true}}},take:2,
            });
            if(matches.length!==1) throw new Error(`Select exactly one mapped ${platform} destination in project settings.`);
            const provider=matches[0];
            if(provider.oauthProvider?.expiresAt && (platformName==="linkedin" || provider.oauthProvider.expiresAt>1e12) && provider.oauthProvider.expiresAt<=Date.now()) {
              throw new Error(`Your ${platform} connection has expired. Reconnect it before scheduling this campaign.`);
            }
            providers.set(platformName,provider.oauthProviderId);
          } else {
            const provider = await tx.projectToOAuthProvider.findFirst({where, select:{oauthProviderId:true}});
            if (!provider) throw new Error(`No OAuth provider mapped. Please connect your ${platform} account in project settings.`);
            providers.set(platformName, provider.oauthProviderId);
          }
        }
      }

      const rows: Prisma.ScheduledPostCreateManyInput[] = [];
      const startDate = new Date(campaign.startDate);
      for (const chat of campaign.chats) {
        const target = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate() + chat.day - 1));
        const date = convertLocalTimeToUTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), hours, minutes, timezoneToUse);
        if (!Number.isFinite(date.getTime())) throw new Error("Invalid scheduled date");
        // Existing campaigns can resume on their remaining future days.
        if (date.getTime() <= now) continue;

        if (blog) {
          rows.push({
            projectId, platform: "webhook", content: "", date, status: "pending", oauthProviderId: null,
            meta: {
              type: "blog-news", campaignId, day: chat.day,
              topics: metadata?.topics || [], angles: metadata?.angles || [],
              webhook: (metadata?.webhook || "").trim(),
              platforms: selectedPlatforms, timezone: timezoneToUse, localTime: autoPostTime,
            },
          });
          continue;
        }

        const contents = (chat.contents as Record<string, string>) || {};
        const media = (chat.media as Record<string, string>) || {};
        for (const platform of selectedPlatforms) {
          const platformName = platform === PLATFORM_IDS.X ? "twitter" : platform;
          const platformMedia = media[platform] || media[platformName];
          if (custom && (chat.status !== "GENERATED" || !(contents[platform] || contents[platformName])?.trim())) {
            throw new Error("Generate and review each custom-topic post before scheduling it.");
          }
          if (platform === PLATFORM_IDS.INSTAGRAM && !platformMedia) {
            throw new Error(`Instagram post for day ${chat.day} needs an image. Please generate or upload one first.`);
          }
          rows.push({
            projectId, platform: platformName, content: connected ? "" : contents[platform] || contents[platformName] || "",
            date, status: "pending", oauthProviderId: providers.get(platformName)!,
            ...(!connected && platformMedia ? { media: platformMedia } : {}),
            meta: { campaignId, campaignName: campaign.name || "", day: chat.day, source: connected ? REMOTE_JOBS_SOURCE : custom ? "custom-topics" : "campaign", timezone: timezoneToUse, localTime: autoPostTime },
          });
        }
      }
      if (!rows.length) throw new Error("No future campaign dates to schedule");

      // Repeated confirmation must not duplicate pending posts. Read only this
      // project's pending queue; campaign IDs live in a Mongo JSON field.
      const pending = await tx.scheduledPost.findMany({
        where: { projectId, status: "pending" },
        select: { meta: true, platform: true, date: true, oauthProviderId: true },
      });
      const forCampaign = pending.filter(row => (row.meta as { campaignId?: string } | null)?.campaignId === campaignId);
      const newRows = rows.filter(row => {
        const day = (row.meta as { day: number }).day;
        const matching = forCampaign.filter(existing => existing.platform === row.platform && (existing.meta as { day?: number } | null)?.day === day);
        if (!matching.length) return true;
        const existingMeta = matching[0]?.meta as { platforms?: string[]; webhook?: string;source?:string } | null;
        const newMeta = row.meta as { platforms?: string[]; webhook?: string;source?:string };
        const sameBlogSettings = !blog || (
          JSON.stringify(existingMeta?.platforms) === JSON.stringify(newMeta.platforms)
          && existingMeta?.webhook === newMeta.webhook
        );
        if (matching.length === 1 && new Date(matching[0].date).getTime() === new Date(row.date).getTime() && matching[0].oauthProviderId === row.oauthProviderId && sameBlogSettings && (!connected || existingMeta?.source===REMOTE_JOBS_SOURCE)) {
          return false;
        }
        throw new Error("This campaign already has a different pending schedule. Turn Auto Post off before changing it.");
      });
      if (forCampaign.some(existing => !rows.some(row => row.platform === existing.platform && (row.meta as { day: number }).day === (existing.meta as { day?: number } | null)?.day))) {
        throw new Error("This campaign already has pending posts outside the selected schedule. Turn Auto Post off before changing it.");
      }

      // Conditional debit prevents concurrent requests from overspending.
      if (coinsToCharge > 0 && userId) {
        const debit = await tx.user.updateMany({
          where: { id: userId, remainingChatGenerations: { gte: coinsToCharge } },
          data: { remainingChatGenerations: { decrement: coinsToCharge } },
        });
        if (debit.count !== 1) throw new Error("Insufficient credits to schedule this campaign");
      }

      // Update the campaign within the same transaction (also serializes two
      // concurrent confirmations). No client-side pre-enabling.
      await tx.campaignPlanner.update({
        where: { id: campaignId },
        data: {
          autoPostEnabled: true, pausedAt: null, autoPostTime, autoPostPlatforms: selectedPlatforms,
          ...(campaign.isStarterCampaign ? { isStarterCampaign: false } : {}),
          ...(blog ? { blogNewsMetadata: {
            ...metadata, topics: metadata?.topics || [], angles: metadata?.angles || [],
            webhook: (metadata?.webhook || "").trim(), platforms: selectedPlatforms, timezone: timezoneToUse,
          } as Prisma.InputJsonValue } : {}),
        },
      });

      if (newRows.length) {
        if (newRows.some(row => new Date(row.date).getTime() <= Date.now())) {
          throw new Error("A scheduled time has just passed. Please select a future time.");
        }
        const created = await tx.scheduledPost.createMany({ data: newRows });
        if (created.count !== newRows.length) throw new Error("Unable to create the complete schedule");
      }
      return { success: true, scheduledCount: rows.length, errors: [] };
    }, { maxWait: 10000, timeout: 30000 });
  } catch (error) {
    console.error("Campaign scheduling failed:", error);
    return {
      success: false,
      scheduledCount: 0,
      errors: [error instanceof Error ? error.message : "Unable to schedule campaign"],
    };
  }
}

