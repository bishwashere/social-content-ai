"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import type { Projects } from "@prisma/client";
import { Check, Copy, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/backend-apis/auth/hooks";
import { useGenerateProjectContent, useGetAllProjectChats } from "@/backend-apis/projects/hooks";
import { PLATFORM_IDS, PLATFORM_ICONS, PLATFORM_LABELS, type PlatformId } from "@/constants/platforms";
import { markFreeCreditsCongratsShown } from "@/server-actions/user-flags";
import type { GetUserSessionResponse } from "@/backend-apis/auth/types";
import { FIRST_POST_PROMPT_PREFIX, isFirstPostPrompt } from "@/lib/chat-title";

// TikTok is video-first; its video tools are available after this text-post experience.
const FIRST_POST_PLATFORMS: PlatformId[] = [
  PLATFORM_IDS.FACEBOOK, PLATFORM_IDS.INSTAGRAM, PLATFORM_IDS.LINKEDIN,
  PLATFORM_IDS.X, PLATFORM_IDS.THREADS, PLATFORM_IDS.REDDIT,
];
const label = (platform: PlatformId) => platform === PLATFORM_IDS.X ? "X (Twitter)" : PLATFORM_LABELS[platform];

export function FirstPostOnboarding({ project }: { project: Projects }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session, isLoading: sessionLoading } = useSession();
  const chats = useGetAllProjectChats({ projectId: project.id });
  const generate = useGenerateProjectContent();
  const [selection, setSelection] = useState<PlatformId[]>([]);
  const [rewardContinued, setRewardContinued] = useState(false);
  const priorResult = chats.data?.find(chat => isFirstPostPrompt(chat.prompt));
  const result = generate.data ?? priorResult;
  const credits = session?.user?.remainingChatGenerations ?? 0;
  const showReward = !rewardContinued && !session?.user?.freeCreditsCongratsShown && !result;

  async function continueReward() {
    setRewardContinued(true);
    if (!session?.user?.id || session.user.freeCreditsCongratsShown) return;
    try {
      await markFreeCreditsCongratsShown(session.user.id);
      queryClient.setQueryData<GetUserSessionResponse>(["session"], old => old && ({
        ...old, user: { ...old.user, freeCreditsCongratsShown: true },
      }));
    } catch {
      // A reward marker must not prevent the student from getting to a post.
      queryClient.invalidateQueries({ queryKey: ["session"] });
    }
  }

  function skip() {
    void continueReward();
    router.replace(`/project/${project.id}?tab=generate`);
  }

  async function createPosts() {
    if (generate.isPending || !selection.length || credits < 1 || result) return;
    let website = "";
    try {
      const link = new URL(project.url || "");
      if (link.protocol === "https:" || link.protocol === "http:") website = link.href;
    } catch {}
    const prompt = `${FIRST_POST_PROMPT_PREFIX} Give the reader one specific, practical reason to care about the product or its subject, with a concrete useful tip or explanation. Use the supplied project description, be concise and natural, and avoid generic hype or unsupported claims. Do not invent testimonials, personal experiences, metrics, events or features. ${website ? `The actual product website is ${website}; include it where appropriate for the platform. Never invent a link.` : "Do not invent links."}`;
    await generate.mutateAsync({
      projectId: project.id,
      projectRelated: true,
      userPrompt: prompt,
      platforms: selection,
    }).catch(() => { /* The mutation already shows the error; the user can retry. */ });
  }

  if (sessionLoading || chats.isLoading) return <div className="max-w-xl mx-auto p-6"><Skeleton className="h-52 w-full rounded-2xl" /></div>;

  const contents = (result?.contents ?? {}) as Record<string, unknown>;
  const media = (result?.media ?? {}) as Record<string, string>;
  const resultPlatforms = FIRST_POST_PLATFORMS.filter(platform => typeof contents[platform] === "string" && !!contents[platform]);
  const step = result ? 3 : showReward ? 1 : 2;

  return <div className="max-w-3xl mx-auto py-8 px-4 space-y-5">
    <div className="flex items-center justify-center gap-2" aria-label={`Step ${step} of 3`}>
      {[1, 2, 3].map(n => <span key={n} className={`h-1.5 w-12 rounded-full ${n <= step ? "bg-primary" : "bg-muted"}`} />)}
    </div>
    {showReward ? (
      <Card className="max-w-xl mx-auto text-center">
        <CardContent className="pt-8 pb-8 space-y-5">
          <div className="mx-auto h-20 w-20 flex items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"><Sparkles className="h-10 w-10" /></div>
          <h1 className="text-3xl font-bold">You’re ready to create!</h1>
          <p className="text-lg">You have <strong>{credits} free credits</strong> to try NextPostAI.</p>
          <p className="text-sm text-muted-foreground">Let’s create your first posts. No social account connection needed.</p>
          <Button className="w-full" size="lg" onClick={continueReward}>Continue</Button>
          <Button variant="ghost" type="button" onClick={skip}>Skip for now</Button>
        </CardContent>
      </Card>
    ) : !result ? (
      <Card className="max-w-2xl mx-auto">
        <CardHeader className="text-center">
          <h1 className="text-2xl sm:text-3xl font-bold">Where do you usually post?</h1>
          <p className="text-sm text-muted-foreground">Select the platforms you use. We’ll make one draft for each.</p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {FIRST_POST_PLATFORMS.map(platform => {
              const selected = selection.includes(platform);
              return <button type="button" key={platform} aria-pressed={selected} disabled={generate.isPending}
                onClick={() => setSelection(prev => prev.includes(platform) ? prev.filter(p => p !== platform) : [...prev, platform])}
                className={`relative flex flex-col items-center gap-2 rounded-xl border p-4 font-medium text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/10" : "border-border hover:bg-muted"}`}>
                <Image src={PLATFORM_ICONS[platform]} alt="" width={28} height={28} />
                {label(platform)}
                {selected && <Check className="absolute right-2 top-2 size-4 text-primary" aria-hidden />}
              </button>;
            })}
          </div>
          <p className="text-sm text-muted-foreground text-center">One generation costs 1 credit, even with multiple platforms selected.</p>
          {generate.isError && <p role="alert" className="text-sm text-destructive">Couldn’t create the posts yet. Please try again.</p>}
          {credits < 1 && <p className="text-sm text-muted-foreground">No credits remaining. You can continue and explore your project.</p>}
          <Button size="lg" className="w-full" disabled={!selection.length || credits < 1} loading={generate.isPending} onClick={createPosts}>
            {generate.isPending ? "Creating your posts…" : `Create ${selection.length || ""} ${selection.length === 1 ? "post" : "posts"}`.replace("  ", " ")}
          </Button>
          {generate.isPending && <p role="status" className="text-center text-sm text-muted-foreground">Preparing your drafts. This can take a moment.</p>}
          <div className="text-center"><Button variant="ghost" type="button" disabled={generate.isPending} onClick={skip}>Skip for now</Button></div>
        </CardContent>
      </Card>
    ) : (
      <div className="space-y-5">
        <div className="text-center">
          <h1 className="text-2xl sm:text-3xl font-bold">Your first posts are ready!</h1>
          <p className="text-sm text-muted-foreground mt-2">Saved privately in your project’s Quick Generate history. Nothing has been published.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {resultPlatforms.map(platform => <Card key={platform} className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base"><Image src={PLATFORM_ICONS[platform]} alt="" width={23} height={23} />{label(platform)}</CardTitle>
              <Button variant="outline" size="sm" onClick={async () => {
                try { await navigator.clipboard.writeText(contents[platform] as string); toast.success("Copied"); }
                catch { toast.error("Could not copy. You can select the text instead."); }
              }}><Copy className="size-4" />{platform === PLATFORM_IDS.INSTAGRAM ? "Copy caption" : "Copy"}</Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {platform === PLATFORM_IDS.INSTAGRAM && media[platform] && (
                <a href={media[platform]} target="_blank" rel="noreferrer"><img className="w-full rounded-md" src={media[platform]} alt="Your generated Instagram text card" /></a>
              )}
              {platform === PLATFORM_IDS.INSTAGRAM && !media[platform] && <p className="text-xs text-muted-foreground">Use this caption with your own photo.</p>}
              <p className="whitespace-pre-wrap text-sm leading-relaxed break-words">{contents[platform] as string}</p>
              {platform === PLATFORM_IDS.REDDIT && <p className="text-xs text-muted-foreground">Check the community’s rules before sharing.</p>}
            </CardContent>
          </Card>)}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Button size="lg" onClick={() => router.push("/dashboard")}>Continue to dashboard</Button>
          <Button size="lg" variant="outline" onClick={() => router.replace(`/project/${project.id}?tab=campaign`)}>Explore campaign planner</Button>
        </div>
        <p className="text-center text-sm"><Link className="underline text-muted-foreground" href={`/project/${project.id}/chat/${result.id}`}>Open saved posts</Link></p>
      </div>
    )}
  </div>;
}
