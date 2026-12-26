"use client";

import {
  useCampaignPlanner,
  useChangeCampaignData,
  useDeleteCampaign,
  useEditChatContent,
  useGenerateCampaignChat,
  useGenerateBlogNewsContent,
  useGetCampaignPlanner,
  useGetCampaignChats,
  useGetOldCampaigns,
  useRetryWebhook,
  useScheduleCampaignPosts,
  useScheduleCampaignTasks,
  useToggleTickMark
} from "@/backend-apis/campaign-planner/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { campaignPlanner } from "@/lib/campaign-planner";
import { CAMPAIGN_SOURCE_GROUPS, CONNECTED_DATA_GOAL, CONNECTED_DATA_PLATFORMS, customTopicsPlan, connectedDataPlan, campaignGoalLabel, isSourceSpecificGoal } from "@/lib/campaign-sources";
import { getCampaignChats } from "@/backend-apis/campaign-planner/campaign-queries";
import sleep from "@/lib/sleep";
import { Calendar, ChevronDown, ChevronsUpDown, ChevronUp, Clock, CopyIcon, HelpCircle, Loader2, Pencil, RefreshCw, Settings, Sparkles, Trash, VideoIcon, Wand2, X } from "lucide-react";
import { useSession } from "@/backend-apis/auth/hooks";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import PostToWall from "@/components/common/post-to-wall";
import Link from "next/link";
import AutoPost from "@/components/common/auto-post";
import Markdown from "react-markdown";
import { Input } from "@/components/ui/input";
import ChangeCampaignName from "../flow/rename-campaign";
import ViewCampaignDetails from "../analytics/campaign-details";
import { confirm } from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/cn";
import { CampaignVideoButton } from "../ui/controls/video-button";
import { CampaignCheckButton } from "../ui/controls/check-button";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SavePlatformCard } from "../scheduling/platform-card";
import { usePricingModal } from "@/providers/pricing-modal-provider";
import { Switch } from "@/components/ui/switch";
import { TimePickerDialog } from "@/components/common/time-picker";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { applyPlaceholders, getProjectPlaceholders } from "@/lib/placeholders";
import { markDemoCampaignCreated } from "@/server-actions/user-flags";
import { ProjectLocationTour } from "@/components/common/project-location-tour";
import { UploadMediaToCampaignChat } from "../flow/upload-media";
import { ViewMedia } from "@/components/social/view-media";
import { useGenerateAIImage } from "@/backend-apis/ai-image/hooks";
import { useGenerateTextCardImage } from "@/backend-apis/text-image/hooks";
import { useRewriteWithAI } from "@/backend-apis/ai-text/hooks";
import { RewriteWithAIDialog } from "@/components/common/rewrite-with-ai-dialog";
import { NewImageButton } from "@/components/common/new-image-button";
import { UploadImageButton } from "@/components/common/upload-image-button";
import { useUploadMediaForCampaignChat } from "@/backend-apis/video-generation/hooks";
import {
  PLATFORMS_WITH_MEDIA_SUPPORT,
  PLATFORM_LABELS,
  PLATFORM_ICONS,
  type PlatformId
} from "@/constants/platforms";
import { checkAllProjectOAuthProviders } from "@/server-actions/check-project-oauth-provider";
import { type OauthPlatform } from "@prisma/client";
import { CampaignAnalyticsSummary } from "../analytics/analytics-summary";
import {
  PLATFORMS,
  ICONS,
  getPrompt,
  BLOG_NEWS_ANGLES,
  ANGLE_DESCRIPTIONS,
  type Props
} from "./campaign.constants";
import { BlogNewsDayContent } from "../content/blog-news-content";
import { DemoChoiceDialog } from "../ui/demo/demo-choice-dialog";
import { DashboardTourPromptDialog } from "../ui/demo/dashboard-tour-prompt-dialog";
import { CampaignAutoplayOverlay } from "../ui/demo/autoplay-overlay";
import { CampaignDemoFeatureTour } from "../ui/demo/feature-tour";
import { ScheduleSuccessModal, type ScheduleSuccessData } from "../ui/schedule-success-modal";

export { PLATFORMS };

type CampaignScheduleFields = {
  startDate: Date | string | null | undefined;
  totalDays?: number | null;
  chatCount?: number | null;
  chats?: { length: number } | null;
};

// Campaign start dates are calendar dates. Keep midnight UTC dates from shifting
// to the previous day when displayed in an American timezone.
function campaignCalendarDate(value: Date | string): Date {
  const date = new Date(value);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Campaign whose last scheduled day is strictly before today (same idea as "older" in the list filter). */
function isPastCampaign(campaign: CampaignScheduleFields): boolean {
  if (!campaign.startDate) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const totalDays =
    campaign.totalDays ??
    campaign.chatCount ??
    (campaign.chats?.length ?? 0);
  if (!totalDays || totalDays === 0) return false;
  const baseDate = campaignCalendarDate(campaign.startDate);
  const lastDayOfCampaign = new Date(baseDate);
  lastDayOfCampaign.setDate(lastDayOfCampaign.getDate() + (totalDays - 1));
  lastDayOfCampaign.setHours(0, 0, 0, 0);
  return lastDayOfCampaign < today;
}

const TARGET_AUDIENCE_TO_SLIDER: Record<string, number> = {
  Light: 1,
  "Light-Moderate": 2,
  Moderate: 3,
  "Moderate-Aggressive": 4,
  Aggressive: 5,
};

function targetAudienceLabelToSlider(label: string | undefined | null): number {
  if (!label) return 3;
  const key = label.trim();
  return TARGET_AUDIENCE_TO_SLIDER[key] ?? 3;
}

export default function CampaignPlannerPage({ project, analyticsEligible = false }: Props) {
  const generate = useGenerateCampaignChat();
  const campaignPlannerMutation = useCampaignPlanner();
  const { id: projectId } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { data: session } = useSession();
  const [selectedGoal, setSelectedGoal] = useState<string | null>(null);
  const [openCampaigns, setOpenCampaigns] = useState<Record<string, boolean>>({});
  const [selectedTargetAudience, setSelectedTargetAudience] = useState<number>(3);   // 1=Light, 2=Light-Moderate, 3=Moderate, 4=Moderate-Aggressive, 5=Aggressive
  const [name, setName] = useState<string>('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(Object.keys(ICONS));
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const planCampaignFormRef = useRef<HTMLDivElement>(null);
  const [planFormScrollTick, setPlanFormScrollTick] = useState(0);
  const [productRelated, setProductRelated] = useState(true);
  const [topics, setTopics] = useState<string[]>([]);
  const [topicInput, setTopicInput] = useState<string>("");
  const [customTopicLines, setCustomTopicLines] = useState("");
  const [connectedDays, setConnectedDays] = useState(14);
  const [selectedAngles, setSelectedAngles] = useState<string[]>([]);
  const [webhook, setWebhook] = useState<string>("");
  const [isCalenderOpen, setIsCalenderOpen] = useState<string[]>([]);   // array of ids
  const updateCampaignData = useChangeCampaignData();
  const deleteCampaignFromDb = useDeleteCampaign();
  const queryClient = useQueryClient();
  const toggleTickMark = useToggleTickMark();
  const [chatLoading, setChatLoading] = useState<{ campaignId: string, day: number } | null>(null);
  const { handleCoinsFinished } = usePricingModal()

  // Autoplay demo (UI-clicked + real generation call)
  const demoRanRef = useRef(false);
  const demoStartPendingRef = useRef(false);
  const demoCancelledRef = useRef(false);
  const demoCampaignNameRef = useRef<string>("");
  const demoCampaignIdRef = useRef<string>("");
  const [demoActive, setDemoActive] = useState(false);
  const [demoCursor, setDemoCursor] = useState<{ x: number; y: number }>({ x: -100, y: -100 });
  const [demoHighlight, setDemoHighlight] = useState<DOMRect | null>(null);
  const [demoLabel, setDemoLabel] = useState<string>("");
  const [showPreDemoMessage, setShowPreDemoMessage] = useState(false); // New state for centered message BEFORE demo
  const [showDemoChoiceDialog, setShowDemoChoiceDialog] = useState(false);
  const [showDashboardTourPrompt, setShowDashboardTourPrompt] = useState(false);
  const [showProjectLocationTour, setShowProjectLocationTour] = useState(false);
  const projectLocationTourShownRef = useRef(false);
  const demoChoiceResolveRef = useRef<((choice: "watch" | "skip") => void) | null>(null);
  const dashboardTourPromptResolveRef = useRef<((choice: "yes" | "no") => void) | null>(null);
  const showCampaignFormRef = useRef(showCampaignForm);

  useEffect(() => {
    showCampaignFormRef.current = showCampaignForm;
  }, [showCampaignForm]);

  useEffect(() => {
    if (planFormScrollTick === 0) return;
    requestAnimationFrame(() => {
      planCampaignFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [planFormScrollTick]);

  useEffect(() => {
    demoCancelledRef.current = false;
    return () => {
      demoCancelledRef.current = true;
    };
  }, []);

  useEffect(() => {
    const shouldAutoplay =
      searchParams.get("autoplay") === "1" ||
      searchParams.get("autoplayCampaign") === "1";
    const fromOnboarding = searchParams.get("fromOnboarding") === "1";

    if (!shouldAutoplay) return;
    if (demoRanRef.current) return;
    if (demoStartPendingRef.current) return;
    demoStartPendingRef.current = true;

    const isAutoplayStillRequested = () => {
      if (typeof window === "undefined") return false;
      const params = new URLSearchParams(window.location.search);
      return params.get("autoplay") === "1" || params.get("autoplayCampaign") === "1";
    };

    const paddedRect = (el: Element | null) => {
      if (!el) return null;
      const r = (el as HTMLElement).getBoundingClientRect();
      return new DOMRect(r.left, r.top, r.width, r.height);
    };

    const DEMO = {
      moveMs: 780,
      beforeClickMs: 260,
      afterClickMs: 700,
      betweenStepsMs: 520,
      pollMs: 140,
      typeMs: 70,
    } as const;

    const moveTo = async (el: Element | null, label: string) => {
      if (demoCancelledRef.current) return;
      setDemoLabel(label);
      const rect = paddedRect(el);
      if (rect) {
        setDemoHighlight(rect);
        setDemoCursor({
          x: rect.left + rect.width / 2,
          y: rect.top + Math.min(18, rect.height / 2),
        });
      }
      await sleep(DEMO.moveMs);
    };

    const clickEl = async (el: Element | null, label: string) => {
      if (demoCancelledRef.current) return;
      await moveTo(el, label);
      if (demoCancelledRef.current) return;
      await sleep(DEMO.beforeClickMs);
      (el as HTMLElement | null)?.click?.();
      await sleep(DEMO.afterClickMs);
    };

    const waitFor = async <T,>(fn: () => T | null, timeoutMs = 7000): Promise<T | null> => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        if (demoCancelledRef.current) return null;
        const v = fn();
        if (v) return v;
        await sleep(DEMO.pollMs);
      }
      return null;
    };

    const waitForBlockersToClose = async (label: string) => {
      setDemoLabel(label);
      setDemoHighlight(null);
      setDemoCursor({ x: -100, y: -100 });
      // Wait indefinitely until blockers are gone (user can hit "Stop demo")
      while (!demoCancelledRef.current && document.querySelector("[data-autoplay-blocker]")) {
        await sleep(200);
      }
      await sleep(250);
    };

    const typeName = async (text: string) => {
      const input = (document.querySelector('[data-campaign-demo="name-input"]') as HTMLInputElement | null);
      if (!input) return;
      await moveTo(input, "Typing campaign name");
      input.focus();
      setName("");
      await sleep(250);
      for (const ch of text) {
        if (demoCancelledRef.current) return;
        setName((prev) => prev + ch);
        await sleep(DEMO.typeMs);
      }
      demoCampaignNameRef.current = text;
      await sleep(350);
    };

    let cancelled = false;
    (async () => {
      // When coming from onboarding, give FreeCreditsCongratsModal time to render.
      // It's shown by PricingModalProvider when first project exists; without this
      // delay the demo can start before the modal is in the DOM and blocks.
      if (fromOnboarding) {
        await sleep(600);
      }

      console.log('[DEMO] Starting demo flow - waiting for blockers to clear');
      // IMPORTANT: Don't "start" the demo at all until blockers are gone.
      while (!cancelled && !demoCancelledRef.current && document.querySelector("[data-autoplay-blocker]")) {
        await sleep(200);
      }
      if (cancelled || demoCancelledRef.current) return;
      if (!isAutoplayStillRequested()) return;
      if (demoRanRef.current) return;

      console.log('[DEMO] Blockers cleared, marking demo as started');
      demoRanRef.current = true;
      demoStartPendingRef.current = false;

      // Clean the URL and check if we need to do project selection flow
      let shouldShowProjectSelection = false;
      try {
        const url = new URL(window.location.href);
        shouldShowProjectSelection = url.searchParams.get("fromOnboarding") === "1";
        url.searchParams.delete("autoplay");
        url.searchParams.delete("autoplayCampaign");
        url.searchParams.delete("fromOnboarding");
        window.history.replaceState({}, "", url.toString());
      } catch (err) {
        console.error('[DEMO] Error parsing URL:', err);
      }

      // Show demo choice dialog FIRST (Watch demo 10s or Skip) - before project selection
      console.log('[DEMO] Showing demo choice dialog');
      flushSync(() => {
        setShowDemoChoiceDialog(true);
      });
      const choicePromise = new Promise<"watch" | "skip">((resolve) => {
        demoChoiceResolveRef.current = (choice) => {
          demoChoiceResolveRef.current = null;
          resolve(choice);
        };
      });
      const choice = await choicePromise;
      flushSync(() => {
        setShowDemoChoiceDialog(false);
      });
      if (demoCancelledRef.current) return;
      if (choice === "skip") {
        console.log('[DEMO] User skipped demo');
        return;
      }

      // If coming from onboarding, show project selection demo
      if (shouldShowProjectSelection) {
        console.log('[DEMO] Coming from onboarding, showing project selection demo');
        
        // Start animated demo (no "Creating your first campaign" message - user already chose to watch)
        flushSync(() => {
          setDemoActive(true);
        });
        
        setDemoLabel("Let me show you where your projects are");
        await sleep(800);
        
        if (demoCancelledRef.current) return;
        
        // Step 1: Expand sidebar if collapsed
        console.log('[DEMO] Checking sidebar state');
        const sidebarElement = document.querySelector('[data-sidebar="sidebar"]');
        if (sidebarElement?.getAttribute('data-state') === 'collapsed') {
          const railButton = document.querySelector('[data-sidebar="rail"]') as HTMLElement;
          if (railButton) {
            await clickEl(railButton, "Opening sidebar");
            await sleep(400);
          }
        }
        
        if (demoCancelledRef.current) return;
        
        // Step 2: Click project selector
        console.log('[DEMO] Looking for project selector');
        const projectSelector = await waitFor(
          () => document.querySelector('[data-project-selector="true"]') as HTMLElement | null,
          5000
        );
        
        if (!projectSelector) {
          console.error('[DEMO] Project selector not found');
        } else {
          await clickEl(projectSelector, "This is where you switch projects");
          await sleep(1500);
          
          if (demoCancelledRef.current) return;
          
          // Step 3: Show the project in the list (Active Project or Switch list)
          console.log('[DEMO] Highlighting current project in list');
          const currentProjectButton = await waitFor(
            () => document.querySelector(`[data-project-item="true"][data-project-id="${projectId}"]`) as HTMLElement | null,
            5000
          );
          
          if (currentProjectButton) {
            await moveTo(currentProjectButton, `"${project?.name}" is your current project`);
            await sleep(2000);
            if (demoCancelledRef.current) return;
          }
        }
        
        // Always close the project selector before continuing (works for 1 project or many)
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        document.dispatchEvent(escapeEvent);
        window.dispatchEvent(new CustomEvent('nextpostai:close-project-selector'));
        await sleep(500);
        
        // Stop the animated demo
        setDemoActive(false);
        setDemoHighlight(null);
        setDemoCursor({ x: -100, y: -100 });
        setDemoLabel("");
        
        await sleep(500);
      }

      // Continue with normal demo flow
      
      // Skip the project location tour for first-time users coming from onboarding
      // since we just showed them the project selector in the animated demo
      if (shouldShowProjectSelection) {
        projectLocationTourShownRef.current = true; // Mark as shown so it doesn't appear
      }

      // NEW: After credit modal closes, show project location tour ONCE
      // Only show if NOT coming from onboarding (since we already showed project selector)
      if (!projectLocationTourShownRef.current) {
        console.log('[DEMO] Showing project location tour');
        projectLocationTourShownRef.current = true;
        setShowProjectLocationTour(true);
        
        // Wait for tour to be dismissed by user (check DOM or wait for state change)
        // We'll poll to check if tour is still open by checking if the component is rendered
        while (!demoCancelledRef.current) {
          await sleep(200);
          // Check if tour dialog is still in DOM
          const tourElement = document.querySelector('[data-tour="project-location"]');
          if (!tourElement) {
            break;
          }
        }
        await sleep(500); // Brief pause after tour closes
        console.log('[DEMO] Project location tour completed');
      }

      if (demoCancelledRef.current) return;

      // Ensure project selector is closed before campaign creation demo
      window.dispatchEvent(new CustomEvent('nextpostai:close-project-selector'));
      await sleep(300);

      // NOW start the actual demo
      setDemoActive(true);
      setDemoLabel("Starting campaign setup");
      setDemoHighlight(null);
      setDemoCursor({ x: -100, y: -100 });
      
      await sleep(800); // Brief pause before first action
      if (demoCancelledRef.current) return;

      // 1) Click "Plan Campaign"
      if (!showCampaignFormRef.current) {
        const planBtn = await waitFor(() => document.querySelector('[data-campaign-demo="plan-button"]') as HTMLElement | null, 7000);
        await clickEl(planBtn, "Clicking Plan Campaign");
      }
      await sleep(DEMO.betweenStepsMs);

      // 2) Clear platforms first so selection is visible
      setDemoLabel("Resetting selections");
      setSelectedPlatforms([]);
      await sleep(650);

      // 3) Name
      await waitFor(() => document.querySelector('[data-campaign-demo="name-input"]') as HTMLElement | null, 7000);
      await typeName(`${project?.name || "New Project"} Campaign`);
      await sleep(DEMO.betweenStepsMs);

      // 4) Goal (choose the first non Blog News goal)
      const demoGoalId = campaignPlanner.find((g) => g.id !== "blog-news")?.id || campaignPlanner[0]?.id;
      if (demoGoalId) {
        const goalEl = await waitFor(
          () => document.querySelector(`label[data-campaign-demo-goal="${demoGoalId}"]`) as HTMLElement | null,
          7000
        );
        await clickEl(goalEl, "Selecting a goal");
      }
      await sleep(DEMO.betweenStepsMs);

      // 5) Platforms
      const platformKeys = ["facebook", "linkedin"];
      for (const key of platformKeys) {
        const el = await waitFor(
          () => document.querySelector(`[data-campaign-demo-platform="${key}"]`) as HTMLElement | null,
          7000
        );
        await clickEl(el, `Selecting platform: ${key}`);
        await sleep(420);
      }
      await sleep(DEMO.betweenStepsMs);

      // 6) Audience intensity
      const slider = await waitFor(() => document.querySelector('[data-campaign-demo="audience-slider"]') as HTMLElement | null, 7000);
      await moveTo(slider, "Choosing target audience intensity");
      setSelectedTargetAudience(3);
      await sleep(450);
      // Move left (decrease) to Light-Mod
      setSelectedTargetAudience(2);
      await sleep(750);

      // 7) Generate (real call)
      const genBtn = await waitFor(() => document.querySelector('[data-campaign-demo="generate-button"]') as HTMLElement | null, 7000);
      await clickEl(genBtn, "Generating campaign");
      await sleep(550);

      // 8) Confirm dialog (coins confirmation) — click the confirm action
      const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]') as HTMLElement | null, 7000);
      if (dialog) {
        const buttons = Array.from(dialog.querySelectorAll("button"));
        const confirmBtn = buttons[buttons.length - 1] as HTMLElement | undefined;
        if (confirmBtn) {
          await clickEl(confirmBtn, "Confirming generation");
        }
      }

      // If credits/paywall/coins UI appears, pause until it is dismissed.
      if (document.querySelector("[data-autoplay-blocker]")) {
        await waitForBlockersToClose("Waiting for credits screen to close…");
      }

      // Let the user see the "Creating campaign..." state
      await sleep(900);

      // 9) Open the newly created campaign in the list
      const findCampaignRowByName = (campaignName: string) => {
        const rows = Array.from(
          document.querySelectorAll('[data-campaign-demo="campaign-row"]')
        ) as HTMLElement[];
        return (
          rows.find((r) => (r.getAttribute("data-campaign-demo-campaign-name") || "") === campaignName) ||
          null
        );
      };

      const demoCampaignName = demoCampaignNameRef.current || `${project?.name || "New Project"} Campaign`;
      const campaignRow = await waitFor(
        () => findCampaignRowByName(demoCampaignName),
        20000
      );
      if (campaignRow) {
        await clickEl(campaignRow, "Opening your campaign");
        await sleep(700);

        const campaignId = campaignRow.getAttribute("data-campaign-demo-campaign-id") || "";
        if (campaignId) {
          demoCampaignIdRef.current = campaignId;
        }
      }

      // After expanding, the demo is complete
      // Wait for the controls to exist in the DOM to ensure campaign is fully loaded
      await waitFor(
        () =>
          document.querySelector(
            `[data-campaign-mini-tour="auto-post"][data-campaign-mini-tour-campaign-id="${demoCampaignIdRef.current}"]`
          ) as HTMLElement | null,
        10000
      );

      setDemoActive(false);
      setDemoHighlight(null);
      setDemoCursor({ x: -100, y: -100 });
      setDemoLabel("");
      
      // Mark demo campaign as created in database
      if (session?.user?.id) {
        markDemoCampaignCreated(session.user.id).catch(console.error);
      }
      
      // Ask if user wants a dashboard tour
      flushSync(() => {
        setShowDashboardTourPrompt(true);
      });
      const tourChoice = await new Promise<"yes" | "no">((resolve) => {
        dashboardTourPromptResolveRef.current = (choice) => {
          dashboardTourPromptResolveRef.current = null;
          resolve(choice);
        };
      });
      flushSync(() => {
        setShowDashboardTourPrompt(false);
      });
      if (tourChoice === "yes") {
        router.push("/dashboard?tour=dashboard");
      }

      console.log('[DEMO] Demo completed successfully');
      return;
    })();
    return () => {
      cancelled = true;
      // If effect is torn down before starting, allow a future run when appropriate.
      if (!demoRanRef.current) {
        demoStartPendingRef.current = false;
      }
    };
  }, [searchParams, router, project?.name, session?.user?.id]);

  const [showPast, setShowPast] = useState(false);

  const [isCampaignStartDateSettingsOpen, setIsCampaignStartDateSettingsOpen] = useState<string[]>([]);
  const [pendingRepeatConfirmId, setPendingRepeatConfirmId] = useState<string | null>(null);
  const [isTimePickerOpen, setIsTimePickerOpen] = useState<Record<string, boolean>>({});
  const [isPlatformSelectorOpen, setIsPlatformSelectorOpen] = useState<Record<string, boolean>>({});
  const [selectedPlatformsForAutoPost, setSelectedPlatformsForAutoPost] = useState<Record<string, string[]>>({});
  const [campaignTimezones, setCampaignTimezones] = useState<Record<string, string>>({});
  const [disconnectedPlatformsWarning, setDisconnectedPlatformsWarning] = useState<{
    campaignId: string;
    disconnected: string[];
    connected: string[];
  } | null>(null);
  const [checkingOAuthForCampaign, setCheckingOAuthForCampaign] = useState<string | null>(null);
  const [showOldCampaigns, setShowOldCampaigns] = useState(false);
  const [scheduleSuccess, setScheduleSuccess] = useState<ScheduleSuccessData | null>(null);
  const scheduleCampaignPosts = useScheduleCampaignPosts();
  const scheduleCampaignTasks = useScheduleCampaignTasks();
  const generateBlogNews = useGenerateBlogNewsContent();
  const retryWebhook = useRetryWebhook();

  // Load only current campaign metadata initially (without chats) for faster initial load
  const campaignPlannerData = useGetCampaignPlanner({
    projectId: projectId as string,
    loadChats: false, // Start with metadata only
    limit: 3, // Show the three newest active campaigns initially
  });

  // Load old campaigns only when "Show older campaigns" button is clicked
  const oldCampaignsData = useGetOldCampaigns(
    projectId as string,
    showOldCampaigns // Only load when showOldCampaigns is true
  );

  // Reddit: suggested subreddits for this project (shown per day in campaign)
  const { data: subredditSuggestionsData } = useQuery({
    queryKey: ["project-subreddit-suggestions", projectId],
    queryFn: async () => {
      const res = await fetch(`/api/projects/${projectId}/subreddit-suggestions`);
      if (!res.ok) return { subreddits: [] as string[] };
      const json = await res.json();
      return json.data ?? { subreddits: [] as string[] };
    },
    enabled: !!projectId && !!project?.id,
  });
  const subredditSuggestions = subredditSuggestionsData?.subreddits ?? [];

  // Track loaded chats for each campaign
  const [loadedChats, setLoadedChats] = useState<Record<string, any[]>>({});
  const [loadingChats, setLoadingChats] = useState<Set<string>>(new Set());

  // Clear state and cancel queries when project changes (like a refresh)
  // This ensures we start fresh when switching projects
  useEffect(() => {
    // Cancel all pending campaign planner queries for the previous project
    queryClient.cancelQueries({
      queryKey: ["campaignPlanner"],
      exact: false,
    });
    
    // Clear all campaign planner queries from cache
    queryClient.removeQueries({
      queryKey: ["campaignPlanner"],
      exact: false,
    });
    
    // Clear component state
    setLoadedChats({});
    setLoadingChats(new Set());
    setOpenCampaigns({});
    setShowOldCampaigns(false);
    
    console.log(`[CampaignPlannerPage] Cleared all queries and state for project switch to: ${projectId}`);
  }, [projectId, queryClient]);

  // Load chats when campaigns are opened
  useEffect(() => {
    // Don't try to load chats if campaign data hasn't loaded yet
    if (!campaignPlannerData.data) return;

    const loadChatsForCampaign = async (campaignId: string) => {
      // Skip if already loaded or loading
      if (loadedChats[campaignId] || loadingChats.has(campaignId)) {
        return;
      }

      // Verify campaign exists in current project before loading chats
      // Include both current and old campaigns when showOldCampaigns is true
      const currentCampaignIds = new Set(
        (campaignPlannerData.data.chatsGroupedByCampaign || []).map((c: { id: string }) => c.id)
      );
      const oldCampaignIds = showOldCampaigns && oldCampaignsData.data?.chatsGroupedByCampaign
        ? new Set(oldCampaignsData.data.chatsGroupedByCampaign.map((c: { id: string }) => c.id))
        : new Set<string>();
      const allCampaignIds = new Set([...currentCampaignIds, ...oldCampaignIds]);
      if (!allCampaignIds.has(campaignId)) {
        // Campaign doesn't exist in current project, remove from openCampaigns
        setOpenCampaigns(prev => {
          const next = { ...prev };
          delete next[campaignId];
          return next;
        });
        return;
      }

      setLoadingChats(prev => new Set(prev).add(campaignId));
      try {
        const { getCampaignChats } = await import("@/backend-apis/campaign-planner/index");
        const result = await getCampaignChats(campaignId);
        if (result) {
          setLoadedChats(prev => ({
            ...prev,
            [campaignId]: result.chats,
          }));
        }
      } catch (error) {
        console.error(`Failed to load chats for campaign ${campaignId}:`, error);
      } finally {
        setLoadingChats(prev => {
          const next = new Set(prev);
          next.delete(campaignId);
          return next;
        });
      }
    };

    // Load chats for all opened campaigns
    Object.keys(openCampaigns).forEach(campaignId => {
      if (openCampaigns[campaignId] && !loadedChats[campaignId]) {
        loadChatsForCampaign(campaignId);
      }
    });
  }, [openCampaigns, loadedChats, loadingChats, campaignPlannerData.data, oldCampaignsData.data, showOldCampaigns]);

  // Merge loaded chats and old campaigns into campaign data
  const mergedCampaignData = useMemo(() => {
    const currentCampaigns = campaignPlannerData.data?.chatsGroupedByCampaign || [];
    const oldCampaigns = showOldCampaigns && oldCampaignsData.data?.chatsGroupedByCampaign 
      ? oldCampaignsData.data.chatsGroupedByCampaign 
      : [];

    // Combine current and old campaigns
    const allCampaigns = [...currentCampaigns, ...oldCampaigns];

    // Remove duplicates (in case a campaign appears in both)
    const uniqueCampaigns = Array.from(
      new Map(allCampaigns.map(campaign => [campaign.id, campaign])).values()
    );

    // Sort newest-created first; settings changes must not reorder campaigns
    // Handle dates that might be strings (from API) or Date objects
    uniqueCampaigns.sort((a, b) => {
      const aTime = a.createdAt instanceof Date ? a.createdAt.getTime() : new Date(a.createdAt).getTime();
      const bTime = b.createdAt instanceof Date ? b.createdAt.getTime() : new Date(b.createdAt).getTime();
      return bTime - aTime;
    });

    return {
      chatsGroupedByCampaign: uniqueCampaigns.map(campaign => {
        // If chats are loaded for this campaign, use them
        if (loadedChats[campaign.id]) {
          return {
            ...campaign,
            chats: loadedChats[campaign.id],
          };
        }
        // Otherwise return campaign as-is (may have empty chats array from metadata)
        return campaign;
      }),
    };
  }, [campaignPlannerData.data, oldCampaignsData.data, showOldCampaigns, loadedChats]);

  const prefillPlanFormFromCampaign = useCallback(
    async (campaign: {
      id?: string;
      name: string;
      goal: string;
      targetAudience: string;
      platforms: string[];
      blogNewsMetadata?: unknown;
    }) => {
      const goalEntry = campaignPlanner.find(
        (g) => g.goal.toLowerCase() === campaign.goal.toLowerCase()
      );
      if (!goalEntry) {
        toast.error("Could not load this campaign's plan template.");
        return;
      }
      const baseName = (campaign.name || "").trim() || "Campaign";
      setName(`${baseName} (copy)`);
      setSelectedGoal(goalEntry.id);
      setSelectedPlatforms(
        campaign.platforms?.length ? [...campaign.platforms] : Object.keys(ICONS)
      );
      setSelectedTargetAudience(targetAudienceLabelToSlider(campaign.targetAudience));

      const meta = campaign.blogNewsMetadata as {
        topics?: string[];
        angles?: string[];
        webhook?: string;
        productRelated?: boolean;
      } | null;

      if (goalEntry.id === "custom-topics" || goalEntry.id === "connected-data") {
        if (!campaign.id) { toast.error("Unable to load the original daily topics."); return; }
        const result = await getCampaignChats(campaign.id);
        const chats = result?.chats;
        if (!Array.isArray(chats) || !chats.length) { toast.error("Unable to load the original daily topics."); return; }
        if (goalEntry.id === "custom-topics") {
          setCustomTopicLines([...chats].sort((a,b)=>a.day-b.day).map(c=>c.title || "").join("\n"));
        } else {
          setConnectedDays(chats.length);
          setSelectedPlatforms(campaign.platforms.filter((p:string) => CONNECTED_DATA_PLATFORMS.includes(p as any)));
        }
        setProductRelated(false);
        setTopics([]);
        setSelectedAngles([]);
        setWebhook("");
      } else if (goalEntry.id === "blog-news") {
        setTopics(meta?.topics?.length ? [...meta.topics] : []);
        setSelectedAngles(meta?.angles?.length ? [...meta.angles] : []);
        setWebhook(meta?.webhook ?? "");
        setProductRelated(meta?.productRelated ?? true);
      } else {
        setTopics([]);
        setSelectedAngles([]);
        setWebhook("");
        setProductRelated(true);
      }
      setTopicInput("");
      setShowCampaignForm(true);
      setPlanFormScrollTick((n) => n + 1);
    },
    []
  );

  const onGenerate = async () => {
    if (!name) {
      toast.error("Please enter campaign name!");
      return;
    }
    if (!selectedGoal) {
      toast.error("Please select a goal!");
      return;
    }

    if (!selectedPlatforms.length) { toast.error("Choose at least one platform."); return; }

    // Validate Blog News specific fields
    if (selectedGoal === "blog-news") {
      if (topics.length === 0) {
        toast.error("Please add at least one topic!");
        return;
      }
      if (selectedAngles.length === 0) {
        toast.error("Please select at least one angle!");
        return;
      }
      if (!webhook.trim()) {
        toast.error("Please enter a webhook URL!");
        return;
      }
    }

    const selectedCampaignPlanner = campaignPlanner.find(goal => goal.id === selectedGoal);
    if (!selectedCampaignPlanner) {
      toast.error("Failed to find plan");
      return;
    }
    let intensityPlan = selectedCampaignPlanner.intensityPlans[selectedTargetAudience - 1];
    try {
      if(selectedGoal === "custom-topics") intensityPlan = customTopicsPlan(customTopicLines);
      if(selectedGoal === "connected-data") intensityPlan = connectedDataPlan(connectedDays);
    } catch(e) { toast.error(e instanceof Error ? e.message : "Invalid daily plan"); return; }
    if (!intensityPlan) {
      toast.error("Invalid audience level selected for this goal.");
      return;
    }

    // For Blog News, we don't need coins since we're not generating content
    if (selectedGoal !== "blog-news" && selectedGoal !== "connected-data") {
      // Coins needed = platforms × total days (1 coin per platform per day)
      const totalDays = intensityPlan.data.length;
      const totalCoins = selectedPlatforms.length * totalDays;
      const userCoins = session?.user?.remainingChatGenerations || 0;

      // The first campaign for a project is a "starter campaign": generation is free,
      // coins are only charged when the user confirms scheduling.
      const isStarterCampaign = (campaignPlannerData.data?.chatsGroupedByCampaign?.length ?? 0) === 0;

      if (!isStarterCampaign) {
        // Check if user has enough coins for full campaign generation
        if (userCoins < totalCoins) {
          toast.error(`You need ${totalCoins} coins to auto-generate all ${totalDays} days of content (${selectedPlatforms.length} platforms × ${totalDays} days). You have ${userCoins}.`);
          handleCoinsFinished();
          return;
        }

        const yes = await confirm({
          title: 'Do you want to generate campaign?',
          description: `Generating Campaign will auto-generate all ${totalDays} days of content and use ${totalCoins} coins (${selectedPlatforms.length} platforms × ${totalDays} days).`
        })
        if (!yes) return;
      }
    }

    const plan = {
      ...intensityPlan,
      goal: selectedCampaignPlanner.goal
    };

    setShowCampaignForm(false);

    try {
      // Use selected platforms for all campaign types
      const { data: d } = await campaignPlannerMutation.mutateAsync({
        projectId: projectId as string,
        campaignName: name,
        plan,
        platforms: selectedPlatforms,
        // Pass Blog News metadata if it's a Blog News campaign
        ...(selectedGoal === "blog-news" ? {
          blogNewsMetadata: {
            topics,
            angles: selectedAngles,
            webhook: webhook.trim(), // Trim whitespace but preserve the exact URL
            platforms: selectedPlatforms, // Include platforms in metadata
            targetAudience: intensityPlan.targetAudience || "Moderate",
            productRelated,
          }
        } : {})
      });

      // Metadata is stored in database, no need to store in local state

      // New drafts remain visible in the active list until explicitly paused.
      await campaignPlannerData.refetch();
      // Clear loaded chats cache since campaign data has changed
      setLoadedChats({});

      // Auto-generate content for every day (non-Blog News campaigns only)
      if (selectedGoal !== "blog-news" && selectedGoal !== "connected-data" && d?.chats && d.chats.length > 0) {
        const sortedChats = [...d.chats].sort((a, b) => a.day - b.day);
        for (const chat of sortedChats) {
          const result = await generateChat(projectId as string, d.id, chat.day, chat.title);
          if (result.insufficientCoins) break;
        }
      }
    } catch { }
  };

  const generateChat = async (
    projectId: string,
    campaignId: string,
    day: number,
    title: string | null
  ): Promise<{ insufficientCoins: boolean }> => {
    setChatLoading({ campaignId: campaignId, day: day });
    try {
      const result = await generate.mutateAsync({
        projectId: projectId,
        id: campaignId,
        prompt: getPrompt(`Day: ${day} Title: ${title}`),
        day: day,
        productRelated
      });
      if (!result.success) {
        toast.error(result.message || "Failed to generate campaign chat");
        if (result.insufficientCoins) {
          handleCoinsFinished();
          setChatLoading(null);
          return { insufficientCoins: true };
        }
      }
      // Clear loaded chats cache for this campaign BEFORE refetching
      setLoadedChats(prev => {
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
      // Wait for refetch to complete so UI updates with fresh data
      await campaignPlannerData.refetch();
    } catch { }
    setChatLoading(null);
    return { insufficientCoins: false };
  }

  // Auto-generate pending chats for existing campaigns on initial page load
  // useEffect(() => {
  //   if (campaignPlannerData.isLoading || !campaignPlannerData.data) return;
  //   (async () => {
  //     if (campaignPlannerData.data)
  //       for (const campaign of campaignPlannerData.data.chatsGroupedByCampaign) {
  //         for (const chat of campaign.chats) {
  //           if (chat.status === "PENDING") {
  //             try {
  //               await generate.mutateAsync({
  //                 projectId: projectId as string,
  //                 id: campaign.id,
  //                 prompt: getPrompt(`Day: ${chat.day} Title: ${chat.title}`),
  //                 userId: session?.user?.id as string,
  //                 day: chat.day
  //               });
  //               await sleep(2000);
  //               campaignPlannerData.refetch();
  //             } catch (err) {
  //               console.error(`Failed to generate Day ${chat.day} for campaign ${campaign.name}`);
  //             }
  //           }
  //         }
  //       }
  //   })();
  // }, [campaignPlannerData?.isLoading]);

  const deleteCampaign = async (campaignId: string, projectId: string) => {
    const yes = await confirm({
      title: "Do you really want to delete this campaign?",
      description: ""
    });
    if (!yes) return;

    const res = await deleteCampaignFromDb.mutateAsync(campaignId);
    if (res) {
      toast.success("Campaign Deleted !");
      // Clear loaded chats cache for deleted campaign
      setLoadedChats(prev => {
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
      queryClient.invalidateQueries({
        queryKey: ["campaignPlanner", projectId],
      });
      await campaignPlannerData.refetch();
    } else {
      toast.error("Error while deleting campaign !")
    }
  }

  // useEffect(() => {
  //   if (!campaignPlannerData?.isLoading && campaignPlannerData?.data) {
  //     setAllCampaigns(campaignPlannerData.data.chatsGroupedByCampaign || []);
  //   }
  // }, [campaignPlannerData?.isLoading, campaignPlannerData?.data]);

  const copyToClipboard = useMemo(
    () => (text: string, platform: string) => {
      navigator.clipboard.writeText(text).then(
        () => toast.success(`${platform} content copied to clipboard!`),
        err => {
          console.error("Could not copy text: ", err);
          toast.error("Failed to copy content");
        }
      );
    },
    []
  );

  // const [isInProgress, setIsInProgress] = useState<string | null>(null);

  //Open all campaigns that are saved in memory, but only for campaigns in the current project
  useEffect(() => {
    // Wait for campaign data to load before trying to restore opened campaigns
    if (!campaignPlannerData.data) return;
    
    const openedCampaigns = localStorage.getItem("openedCampaigns");
    if (openedCampaigns) {
      const openedCampaignsArray = JSON.parse(openedCampaigns) as Record<string, boolean>;
      // Filter to only include campaigns that exist in the current project
      const currentCampaignIds = new Set(
        campaignPlannerData.data.chatsGroupedByCampaign?.map((c: { id: string }) => c.id) || []
      );
      const filteredOpenedCampaigns: Record<string, boolean> = {};
      Object.keys(openedCampaignsArray).forEach(campaignId => {
        if (currentCampaignIds.has(campaignId) && openedCampaignsArray[campaignId]) {
          filteredOpenedCampaigns[campaignId] = true;
        }
      });
      if (Object.keys(filteredOpenedCampaigns).length > 0) {
        setOpenCampaigns(filteredOpenedCampaigns);
      }
    }
  }, [campaignPlannerData.data])
  //Save opened campaings when toggled
  useEffect(() => {
  }, [openCampaigns])

  // useEffect(() => {
  //   if (!campaignPlannerData.data?.chatsGroupedByCampaign) return;

  //   const anyLoading = campaignPlannerData.data.chatsGroupedByCampaign.find(campaign => {
  //     const totalChats = campaign.chats.length;
  //     const loadedChats = campaign.chats.filter(chat =>
  //       chat.contents && Object.keys(chat.contents).length > 0
  //     ).length;

  //     const loadingProgress = totalChats > 0 ? (loadedChats / totalChats) * 100 : 0;

  //     return loadingProgress > 0 && loadingProgress < 100
  //   });

  //   setIsInProgress(anyLoading ? anyLoading.id : null);
  // }, [campaignPlannerData.data?.chatsGroupedByCampaign]);

  const [editingPlatform, setEditingPlatform] = useState<string | null>(null);
  const [editedContent, setEditedContent] = useState<Record<string, string>>({});
  const [editedMediaKey, setEditedMediaKey] = useState<Record<string, string>>({}); // S3 keys for saving to database
  const [editedMediaSignedUrl, setEditedMediaSignedUrl] = useState<Record<string, string>>({}); // Signed URLs for display in UI
  const editContent = useEditChatContent();
  const generateAIImage = useGenerateAIImage();
  const generateTextCardImage = useGenerateTextCardImage();
  const rewriteWithAI = useRewriteWithAI();
  const uploadMedia = useUploadMediaForCampaignChat();
  const projectPlaceholders = useMemo(() => getProjectPlaceholders(project), [project]);
  const handleSave = async (campaignId: string, day: number, platform: string, scheduledPostId?: string) => {
    // You can handle saving here
    console.log("Saving for:", platform, "with content:", editedContent[platform], "mediaKey:", editedMediaKey[platform], "scheduledPostId:", scheduledPostId);
    await editContent.mutateAsync({
      campaignId,
      day,
      platform,
      content: editedContent[platform],
      media: editedMediaKey[platform], // Save the S3 key to database
      scheduledPostId
    })
      .then(() => toast.success(`Content edited for ${platform}`));
    setEditingPlatform(null);
    setEditedMediaKey({});
    setEditedMediaSignedUrl({});
  };

  return (
    <div className="flex flex-col gap-2 items-center justify-center">
      <DemoChoiceDialog
        open={showDemoChoiceDialog}
        onCountdownZero={() => demoChoiceResolveRef.current?.("watch")}
        onSkip={() => demoChoiceResolveRef.current?.("skip")}
      />
      <DashboardTourPromptDialog
        open={showDashboardTourPrompt}
        onConfirm={() => dashboardTourPromptResolveRef.current?.("yes")}
        onSkip={() => dashboardTourPromptResolveRef.current?.("no")}
      />
      {/* Pre-demo centered message - shows BEFORE demo starts */}
      {showPreDemoMessage && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/40 pointer-events-auto" />
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 pointer-events-none">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border px-6 py-5 shadow-lg">
              <div className="text-base sm:text-lg font-semibold">
                Creating your first campaign
              </div>
              <div className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                This can take a few minutes
              </div>
              <div className="text-sm text-slate-700 dark:text-slate-400 mt-4">
                Preparing…
              </div>
            </div>
          </div>
        </>
      )}
      
      <CampaignAutoplayOverlay
        active={demoActive}
        cursor={demoCursor}
        highlight={demoHighlight}
        label={demoLabel}
        onStop={() => {
          demoCancelledRef.current = true;
          setDemoActive(false);
          setDemoHighlight(null);
          setDemoCursor({ x: -100, y: -100 });
          setDemoLabel("");
          setShowPreDemoMessage(false);
          setShowProjectLocationTour(false);
        }}
      />
      <ProjectLocationTour
        isOpen={showProjectLocationTour}
        onClose={() => setShowProjectLocationTour(false)}
        projectName={project?.name || "your project"}
      />
      {!showCampaignForm && (
        <Button 
          size={"xl"} 
          className={cn(
            "z-50 shadow-lg",
            // Mobile/extra small: fixed position, small button in right corner
            "fixed bottom-4 right-4 w-auto min-w-[100px]",
            // Medium and larger screens: full width in body
            "md:static md:w-full md:mt-5 md:right-auto md:bottom-auto",
            // Fixed blue color that doesn't change with dark mode (like Add Project button)
            "bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors",
            !mergedCampaignData?.chatsGroupedByCampaign?.length 
              ? "" 
              : ""
          )} 
          data-campaign-demo="plan-button"
          onClick={() => setShowCampaignForm(true)}
        >
          Plan Campaign
        </Button>
      )}

      {!showCampaignForm && !demoActive && !showDemoChoiceDialog && !mergedCampaignData?.chatsGroupedByCampaign?.length && (
        <Button variant="ghost" size="sm" onClick={() => router.push(`/project/${project.id}?tab=campaign&autoplayCampaign=1`)}>
          Watch a campaign demo
        </Button>
      )}

      {showCampaignForm && (
        <div
          ref={planCampaignFormRef}
          className="w-full max-w-2xl bg-card border border-border p-6 rounded-2xl shadow-md"
        >
          <div className="space-y-5">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold mb-2 text-foreground">Campaign Name:</h2>
              <Input data-campaign-demo="name-input" type="text" name="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <h2 className="text-xl font-semibold mb-2 text-foreground">Choose a campaign type:</h2>
            <RadioGroup
              className="grid gap-3"
              value={selectedGoal || ""}
              onValueChange={(value) => {
                setSelectedGoal(value);
                if(value === "connected-data"){
                  setSelectedPlatforms(prev => prev.filter(p=>CONNECTED_DATA_PLATFORMS.includes(p as any)).length ? prev.filter(p=>CONNECTED_DATA_PLATFORMS.includes(p as any)) : [...CONNECTED_DATA_PLATFORMS]);
                  setProductRelated(false);
                }
                if(value === "custom-topics") setProductRelated(false);
                // Reset topics, angles, and webhook when goal changes
                if (value !== "blog-news") {
                  setTopics([]);
                  setSelectedAngles([]);
                  setWebhook("");
                }
              }}
            >
              {CAMPAIGN_SOURCE_GROUPS.map(group => (
                <section key={group.id} className="rounded-xl border border-border p-3 space-y-2">
                  {group.goalIds.length > 1 ? <div className="font-semibold">{group.label}</div> : null}
                  <div className="flex gap-2 flex-wrap">
                    {campaignPlanner.filter(goal => (group.goalIds as readonly string[]).includes(goal.id)).map(goal => (
                      <div className="flex items-center space-x-2" key={goal.id}>
                        <RadioGroupItem value={goal.id} id={goal.id} />
                        <Label data-campaign-demo-goal={goal.id} htmlFor={goal.id}>{group.goalIds.length===1?group.label:goal.goal}</Label>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{group.description}</p>
                </section>
              ))}
            </RadioGroup>

            <div className="space-y-2">
              <h2 className="text-xl font-semibold mb-2 text-foreground">Select Platforms:</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {PLATFORMS.filter(p=>selectedGoal!=="connected-data" || CONNECTED_DATA_PLATFORMS.includes(p.key as any)).map((p) => (
                  <label
                    key={p.key}
                    data-campaign-demo-platform={p.key}
                    htmlFor={`select-${p.key}`}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border p-3 cursor-pointer transition-colors",
                      selectedPlatforms.includes(p.key) 
                        ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30 dark:border-indigo-400" 
                        : "hover:border-slate-300 dark:hover:border-slate-600 border-border bg-background"
                    )}
                    onClick={() => {
                      if (selectedPlatforms.includes(p.key)) {
                        setSelectedPlatforms(selectedPlatforms.filter(platform => platform !== p.key));
                      } else {
                        setSelectedPlatforms([...selectedPlatforms, p.key]);
                      }
                    }}
                  >

                    <Switch
                      //@ts-expect-error: htmlFor is not a prop of Checkbox but it works
                      htmlFor={`select-${p.key}`} checked={selectedPlatforms.includes(p.key)} />
                    <span className="flex items-center gap-2 text-sm">{p.icon}{p.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {selectedGoal === "custom-topics" && (
              <div className="space-y-2">
                <Label htmlFor="daily-custom-topics">One topic per day (1–30 days)</Label>
                <textarea id="daily-custom-topics" className="w-full min-h-[160px] rounded-md border border-input bg-background p-3 text-sm" value={customTopicLines} onChange={e=>setCustomTopicLines(e.target.value)} placeholder={"Git commits that tell a story\nDebugging with reproducible tests\nHow to write a clear API error"} />
                <p className="text-xs text-muted-foreground">A useful mini lesson or discussion on each topic. The posts are generated for your review, not automatically published. Include any accurate event invitation on its intended day.</p>
              </div>
            )}
            {selectedGoal === "connected-data" && (
              <div className="space-y-2 rounded-xl border p-3">
                <p className="font-semibold">Source: RemoteWorkFromAnywhere jobs</p>
                <p className="text-sm text-muted-foreground">Available in the matching RemoteWorkFromAnywhere project. Each scheduled day selects a recent, visible job at publish time, retains the listed location, and skips when no suitable new listing is available. Facebook and LinkedIn only.</p>
                <Label htmlFor="connected-data-days">Daily posts / days</Label>
                <Input id="connected-data-days" type="number" min={1} max={30} value={connectedDays} onChange={e=>setConnectedDays(Number(e.target.value))}/>
                <p className="text-xs text-muted-foreground">No AI generation or fabricated vacancies. No posts run until you explicitly turn on Auto Post.</p>
              </div>
            )}

            {selectedGoal === "blog-news" && (
              <>
                <p className="rounded-xl border p-3 text-sm text-muted-foreground">Source: relevant Reddit and Hacker News posts. We use the source to write an original blog article, send it to your chosen publishing webhook, then share the returned article link. The publishing destination is not the topic source.</p>
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold mb-2 text-foreground">Topics:</h2>
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        value={topicInput}
                        onChange={(e) => setTopicInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (topicInput.trim() && !topics.includes(topicInput.trim())) {
                              setTopics([...topics, topicInput.trim()]);
                              setTopicInput("");
                            }
                          }
                        }}
                        placeholder="Type a topic and press Enter"
                      />
                      <Button
                        type="button"
                        onClick={() => {
                          if (topicInput.trim() && !topics.includes(topicInput.trim())) {
                            setTopics([...topics, topicInput.trim()]);
                            setTopicInput("");
                          }
                        }}
                      >
                        Add
                      </Button>
                    </div>
                    {topics.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {topics.map((topic, index) => (
                          <Badge key={index} variant="secondary" className="flex items-center gap-1">
                            {topic}
                            <button
                              type="button"
                              onClick={() => setTopics(topics.filter((_, i) => i !== index))}
                              className="ml-1 hover:bg-secondary-foreground/20 rounded-full p-0.5"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h2 className="text-xl font-semibold mb-2 text-foreground">Angles:</h2>
                  <div className="border border-border rounded-lg p-4 flex flex-wrap gap-3 bg-muted/30">
                    {BLOG_NEWS_ANGLES.map((angle) => (
                      <Tooltip key={angle}>
                        <TooltipTrigger asChild>
                          <div className="flex items-center space-x-2">
                            <Checkbox
                              id={`angle-${angle}`}
                              checked={selectedAngles.includes(angle)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedAngles([...selectedAngles, angle]);
                                } else {
                                  setSelectedAngles(selectedAngles.filter(a => a !== angle));
                                }
                              }}
                            />
                            <label
                              htmlFor={`angle-${angle}`}
                              className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer whitespace-nowrap"
                            >
                              {angle}
                            </label>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="max-w-xs">{ANGLE_DESCRIPTIONS[angle]}</p>
                        </TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                  {selectedAngles.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {selectedAngles.map((angle) => (
                        <Badge key={angle} variant="secondary" className="flex items-center gap-1">
                          {angle}
                          <button
                            type="button"
                            onClick={() => setSelectedAngles(selectedAngles.filter(a => a !== angle))}
                            className="ml-1 hover:bg-secondary-foreground/20 rounded-full p-0.5"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-semibold mb-2 text-foreground">Publishing destination (webhook):</h2>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-4 w-4 text-muted-foreground cursor-help" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-md">
                        <div className="space-y-2">
                          <p className="font-semibold">Webhook Integration</p>
                          <p className="text-xs">When a blog is generated, it will be sent to your webhook URL via POST request.</p>
                          <div className="text-xs space-y-1 mt-2">
                            <p className="font-semibold">Request Format:</p>
                            <pre className="bg-background/50 p-2 rounded text-[10px] overflow-x-auto">
{`{
  "day": 1,
  "blog": {
    "title": "Blog Title",
    "content": "MDX content...",
    "tags": ["tag1", "tag2"]
  },
  "timestamp": "2024-01-01T00:00:00.000Z"
}`}
                            </pre>
                            <p className="font-semibold mt-2">Response Format (Expected):</p>
                            <pre className="bg-background/50 p-2 rounded text-[10px] overflow-x-auto">
{`{
  "status": 201,
  "data": {
    "id": "...",
    "slug": "...",
    "title": "...",
    "articleUrl": "https://yoursite.com/ideas/article-slug",
    ...
  },
  "message": "Idea created and published successfully"
}`}
                            </pre>
                            <p className="text-xs mt-2">The articleUrl from data.articleUrl in your response will be saved and displayed in the campaign.</p>
                          </div>
                        </div>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Input
                    type="text"
                    value={webhook}
                    onChange={(e) => {
                      // Store the raw value as entered by user
                      setWebhook(e.target.value);
                    }}
                    placeholder="https://example.com/ideas/receive"
                  />
                </div>
              </>
            )}

            {selectedGoal !== "custom-topics" && selectedGoal !== "connected-data" && <div className="space-y-2">
              <h2 className="text-xl font-semibold text-foreground">Target Audience:</h2>
              <div className="overflow-x-auto pt-3 pb-2 w-full">
                <Slider
                  data-campaign-demo="audience-slider"
                  min={1}
                  max={5}
                  step={1}
                  value={[selectedTargetAudience]}
                  className="w-full"
                  onValueChange={(val) => setSelectedTargetAudience(val[0])}
                />
                <div className="flex justify-between text-xs text-muted-foreground px-1 pt-1">
                  <span>Light</span>
                  <span className="text-[10px]">Light-Mod</span>
                  <span>Moderate</span>
                  <span className="text-[10px]">Mod-Agg</span>
                  <span>Aggressive</span>
                </div>
              </div>
            </div>}

            {selectedGoal !== "custom-topics" && selectedGoal !== "connected-data" && <div className="flex items-center space-x-2">
              <Switch
                checked={productRelated}
                onCheckedChange={(checked) => setProductRelated(checked as boolean)}
                id="checked" />
              <label
                htmlFor="checked"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Related to product
              </label>
            </div>}

            {/* Cost estimator — shown once goal + platforms are chosen */}
            {selectedGoal && selectedPlatforms.length > 0 && (() => {
              if (selectedGoal === "blog-news") {
                return (
                  <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-1.5 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-foreground">
                      <Sparkles className="h-4 w-4 text-blue-500" />
                      Campaign Estimate
                    </div>
                    <p className="text-muted-foreground">
                      Blog News campaigns are <span className="text-foreground font-medium">free to generate</span> — no coins required.
                    </p>
                  </div>
                );
              }
              if (selectedGoal === "connected-data") {
                return <p className="rounded-xl border p-3 text-sm text-muted-foreground">Connected Data uses the source records directly; no AI generation coins are required.</p>;
              }
              const plan = campaignPlanner.find(g => g.id === selectedGoal);
              if (!plan) return null;
              let intensityPlan = plan.intensityPlans[selectedTargetAudience - 1];
              try {if(selectedGoal==="custom-topics") intensityPlan=customTopicsPlan(customTopicLines);}catch{return null;}
              if (!intensityPlan) return null;
              const totalDays = intensityPlan.data.length;
              const totalCoins = selectedPlatforms.length * totalDays;
              const isStarterCampaign = (campaignPlannerData.data?.chatsGroupedByCampaign?.length ?? 0) === 0;
              const userCoins = session?.user?.remainingChatGenerations ?? 0;
              const hasEnoughCoins = isStarterCampaign || userCoins >= totalCoins;
              return (
                <div className={cn(
                  "rounded-xl border p-4 space-y-3 text-sm",
                  hasEnoughCoins
                    ? "border-border bg-muted/40"
                    : "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30"
                )}>
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <Sparkles className="h-4 w-4 text-blue-500" />
                    Campaign Estimate
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="bg-background rounded-lg p-2 border border-border">
                      <p className="text-lg font-bold text-foreground">{totalDays}</p>
                      <p className="text-xs text-muted-foreground">Days</p>
                    </div>
                    <div className="bg-background rounded-lg p-2 border border-border">
                      <p className="text-lg font-bold text-foreground">{selectedPlatforms.length}</p>
                      <p className="text-xs text-muted-foreground">Platforms</p>
                    </div>
                    <div className="bg-background rounded-lg p-2 border border-border">
                      <p className={cn("text-lg font-bold", hasEnoughCoins ? "text-foreground" : "text-red-500")}>
                        {totalCoins}
                      </p>
                      <p className="text-xs text-muted-foreground">Coins</p>
                    </div>
                  </div>
                  {isStarterCampaign ? (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      ✓ Your first campaign generates for free!
                    </p>
                  ) : !hasEnoughCoins ? (
                    <p className="text-xs text-red-500 font-medium">
                      You have {userCoins} coins — {totalCoins - userCoins} more needed to generate this campaign.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      You have {userCoins} coins. This campaign will use {totalCoins}.
                    </p>
                  )}
                </div>
              );
            })()}

            <Button
              size="lg"
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors"
              loading={campaignPlannerMutation.isPending}
              data-campaign-demo="generate-button"
              onClick={onGenerate}
            >
              <Image src="/flash.png" width={24} height={24} className="h-5 w-5 mr-1" alt="Thunder" />
              {selectedGoal === "connected-data" ? "Create Draft" : "Generate Campaign"}
            </Button>
          </div>

        </div>
      )}

      <div className="space-y-6 w-full py-6">
        {campaignPlannerData?.isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="animate-spin h-5 w-5" />
          </div>
        ) : (
          <>
            {!!mergedCampaignData?.chatsGroupedByCampaign?.length && (
              <div className="mb-2">
                <h2 className="text-base font-bold">{showOldCampaigns ? "All Campaigns" : "Active Campaigns"}</h2>
              </div>
            )}
            {!mergedCampaignData?.chatsGroupedByCampaign?.length && !showOldCampaigns && (
              <p className="py-4 text-sm text-muted-foreground">No active campaigns. Open older campaigns to review a plan or turn auto-post on.</p>
            )}
            {/* Show loading below Active Campaigns when generating campaign */}
            {campaignPlannerMutation.isPending && (
              <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating campaign...</span>
              </div>
            )}
            {(() => {
              const allCampaigns = mergedCampaignData?.chatsGroupedByCampaign || [];
              // The server classifies activity from auto-post and queued posts, not dates alone.
              const filteredCampaigns = allCampaigns;

              // Show button if there are campaigns but all are hidden (old campaigns)
              if (allCampaigns.length > 0 && filteredCampaigns.length === 0 && !showOldCampaigns) {
                return (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowOldCampaigns(true)}
                      className="text-xs text-muted-foreground"
                    >
                      Show older campaigns
                    </Button>
                  </div>
                );
              }

              return (
                <>
                  {filteredCampaigns.map((campaign) => {
                    // Toggle Open
                    const isOpen = openCampaigns[campaign.id] || false;
                const toggleOpen = () => {
                  const prevOpenedCampaigns = openCampaigns;
                  const newOpenedCampaigns = { ...prevOpenedCampaigns, [campaign.id]: !isOpen };
                  localStorage.setItem("openedCampaigns", JSON.stringify(newOpenedCampaigns));
                  setOpenCampaigns(newOpenedCampaigns);
                };

                // Open / Close Calendar
                const openCalendar = (campaignId: string) => {
                  if (!isCalenderOpen.includes(campaignId)) {
                    setIsCalenderOpen([...isCalenderOpen, campaignId]);
                  }
                }
                const closeCalendar = (campaignId: string) => {
                  setIsCalenderOpen(isCalenderOpen.filter(id => id !== campaignId));
                }

                // Open / Close Campaign Start Date Settings modal
                const openCampaignStartDateSettings = (campaignId: string) => {
                  if (!isCampaignStartDateSettingsOpen.includes(campaignId)) {
                    setIsCampaignStartDateSettingsOpen([...isCampaignStartDateSettingsOpen, campaignId]);
                  }
                }
                const closeCampaignStartDateSettings = (campaignId: string) => {
                  setIsCampaignStartDateSettingsOpen(isCampaignStartDateSettingsOpen.filter(id => id !== campaignId));
                }

                // To calculate next latest upcoming day to highlight the date
                const baseDate = campaign.startDate ? campaignCalendarDate(campaign.startDate) : new Date();
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const firstUpcomingTimeline = campaign.chats.find((timeline: { day: number }) => {
                  const date = new Date(baseDate.getTime() + (timeline.day - 1) * 86400000);
                  date.setHours(0, 0, 0, 0);
                  return date >= today;
                });
                                const firstUpcomingDay = firstUpcomingTimeline?.day;

                                const totalDaysForPast =
                                  (campaign as { totalDays?: number }).totalDays ??
                                  (campaign as { chatCount?: number }).chatCount ??
                                  (campaign.chats?.length || 0);
                                const campaignIsPast = isPastCampaign({
                                  startDate: campaign.startDate,
                                  totalDays: totalDaysForPast,
                                  chatCount: (campaign as { chatCount?: number }).chatCount,
                                  chats: campaign.chats,
                                });

                                // Campaign has scheduled posts if any loaded chat has scheduledPlatforms (from Schedule / shared)
                                const hasScheduledPosts = (campaign.chats || []).some((chat: any) => {
                                  const sp = chat.scheduledPlatforms as Record<string, unknown> | undefined;
                                  return sp && Object.keys(sp).length > 0;
                                });

                                // Calculate Loading and real progress bar
                const totalChats = campaign.chats.length;
                const passedDays = campaign.chats.filter((chat: { day: number }) => {
                  const chatDate = new Date(baseDate.getTime() + (chat.day - 1) * 86400000);
                  chatDate.setHours(0, 0, 0, 0);
                  return chatDate < today;
                }).length;
                const realProgress = totalChats > 0 ? (passedDays / totalChats) * 100 : 0;
                const hasGeneratedContent = campaign.chats.some((c: any) => c.status !== "PENDING");


                return (
                  <div key={campaign.id} className="border rounded-lg pb-5 bg-muted/50 dark:bg-muted/30 shadow-sm hover:shadow-md transition-shadow border-border/50 dark:border-border/70 backdrop-blur-sm">

                    <div className="w-full relative">
                      {/* <div
                        className={`h-1 ${loadingProgress === 100 ? 'bg-gray-400' : 'bg-green-600'} transition-all duration-300 absolute top-0 left-0 z-0`}
                        style={{ width: `${loadingProgress}%` }}
                      /> */}
                      {realProgress > 0 &&
                        <div
                          className={`h-1 bg-green-600 transition-all duration-300 absolute top-0 left-0 z-10`}
                          style={{ width: `${realProgress}%` }}
                        />
                      }
                      {/* {isInProgress && isInProgress === campaign.id && <LoadingCard loading={isInProgress} />} */}
                      <button
                        className="w-full flex justify-between items-center p-4 font-semibold"
                        data-campaign-demo="campaign-row"
                        data-campaign-demo-campaign-id={campaign.id}
                        data-campaign-demo-campaign-name={campaign.name}
                        onClick={toggleOpen}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {campaign.name}
                          <Badge variant="outline" className="text-xs">
                            {campaign.pausedAt ? "Paused" : !campaign.startDate ? "Draft" : campaignIsPast ? "Ended" : campaign.autoPostEnabled ? "Auto-post on" : "Auto-post off"}
                          </Badge>
                          <div className="hidden sm:block" onClick={(e) => e.stopPropagation()}>
                            <ViewCampaignDetails campaign={campaign} />
                          </div>
                          <p className="text-sm max-md:hidden">• {campaignGoalLabel(campaign.goal)}</p>
                          <p className="text-sm max-md:hidden">• {campaign.targetAudience}</p>
                          <p className="text-sm">•&nbsp;
                            {campaign.startDate ? `Starts ${new Date(campaign.startDate).toLocaleDateString("en-US", {
                              year: "numeric",
                              month: "long",
                              day: "numeric",
                              timeZone: "UTC",
                            })}` : "No start date"}
                          </p>
                          <button className="hidden sm:block" onClick={(e) => { e.stopPropagation(); deleteCampaign(campaign.id, campaign.projectId) }}>
                            <Trash className="size-[14px] stroke-red-500" />
                          </button>
                        </div>
                        <div className="flex justify-end">
                          <div className="px-4 py-0 flex flex-col justify-center gap-3">
                            <div className="flex flex-wrap gap-2 justify-end items-center">

                              {campaignIsPast && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="w-fit text-xs !z-0"
                                  aria-label="Duplicate as new campaign plan"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    prefillPlanFormFromCampaign(campaign);
                                  }}
                                >
                                  <CopyIcon className="h-4 w-4" />
                                  <span className="sr-only">Duplicate as new campaign plan</span>
                                </Button>
                              )}
                              {!campaign.startDate && (
                              <div onClick={(e) => e.stopPropagation()} className="z-30">
                                <DatePicker
                                  // selected={selectedDate}
                                  onChange={(date) => {
                                    if (date) {
                                      updateCampaignData.mutate({ id: campaign.id, startDate: date })
                                      closeCalendar(campaign.id);
                                    }
                                  }}
                                  open={isCalenderOpen.includes(campaign.id)}
                                  onFocus={() => openCalendar(campaign.id)}
                                  onClickOutside={() => closeCalendar(campaign.id)}
                                  showPopperArrow={true}
                                  className="text-xs"
                                  calendarClassName="!z-50"
                                  customInput={
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="w-fit text-xs !z-0"
                                      aria-label="Change campaign start date"
                                    >
                                      <Calendar />
                                      <span className="sr-only">Change campaign start date</span>
                                    </Button>
                                  }
                                  disabled={updateCampaignData.isPending}
                                />
                              </div>
                              )}
                              {!(campaign.autoPostEnabled || hasScheduledPosts) && (
                              <div
                                data-campaign-mini-tour="auto-post"
                                data-campaign-mini-tour-campaign-id={campaign.id}
                                onClick={(e) => e.stopPropagation()}
                                className="z-30 flex items-center gap-2 border rounded-md px-3 py-1.5"
                              >
                                <Switch
                                  checked={campaign.autoPostEnabled || hasScheduledPosts || false}
                                  onCheckedChange={async (checked) => {
                                    if (checked && !campaign.startDate) {
                                      toast.error("Please set a start date first");
                                      return;
                                    }
                                    if (checked) {
                                      if (!session?.user?.id) return;

                                      // Initialize selected platforms
                                      const platformsToCheck: string[] =
                                        campaign.autoPostPlatforms && campaign.autoPostPlatforms.length > 0
                                          ? campaign.autoPostPlatforms
                                          : campaign.platforms;

                                      if (!selectedPlatformsForAutoPost[campaign.id]) {
                                        setSelectedPlatformsForAutoPost({
                                          ...selectedPlatformsForAutoPost,
                                          [campaign.id]: platformsToCheck,
                                        });
                                      }

                                      // Check OAuth connections before showing platform selector
                                      setCheckingOAuthForCampaign(campaign.id);
                                      try {
                                        const oauthPlatforms = platformsToCheck.map(
                                          (p) => (p === "x" ? "twitter" : p)
                                        ) as OauthPlatform[];
                                        const results = await checkAllProjectOAuthProviders(
                                          projectId as string,
                                          session.user.id,
                                          oauthPlatforms
                                        );
                                        const disconnected = platformsToCheck.filter((p) => {
                                          const key = (p === "x" ? "twitter" : p) as OauthPlatform;
                                          return !results[key]?.hasProviderConnected;
                                        });
                                        const connected = platformsToCheck.filter((p) => {
                                          const key = (p === "x" ? "twitter" : p) as OauthPlatform;
                                          return results[key]?.hasProviderConnected;
                                        });
                                        if (disconnected.length > 0) {
                                          // Show warning immediately — don't open platform selector yet
                                          setDisconnectedPlatformsWarning({
                                            campaignId: campaign.id,
                                            disconnected,
                                            connected,
                                          });
                                        } else {
                                          // All connected — open platform selector
                                          setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true });
                                        }
                                      } finally {
                                        setCheckingOAuthForCampaign(null);
                                      }
                                      return;
                                    } else {
                                      // Disable auto-post
                                      await updateCampaignData.mutateAsync({
                                        id: campaign.id,
                                        autoPostEnabled: false,
                                      });
                                    }
                                  }}
                                />
                                <Label className="text-xs cursor-pointer">Auto-post</Label>
                                {campaign.autoPostEnabled && campaign.autoPostTime && (() => {
                                  const tz = (campaign.blogNewsMetadata as any)?.timezone || campaignTimezones[campaign.id] || "America/New_York";
                                  // Get timezone abbreviation using Intl API
                                  const tzAbbr = (() => {
                                    try {
                                      return new Date().toLocaleString("en-US", { timeZoneName: "short", timeZone: tz }).split(" ").pop() || tz;
                                    } catch { return tz; }
                                  })();
                                  return (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-auto p-1 text-xs"
                                      onClick={() => {
                                        // When editing, open platform selector first
                                        setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true });
                                      }}
                                    >
                                      <Clock className="h-3 w-3 mr-1" />
                                      {campaign.autoPostTime} {tzAbbr}
                                    </Button>
                                  );
                                })()}
                              </div>
                              )}
                              {/* Platform Selection Dialog */}
                              <Dialog
                                open={isPlatformSelectorOpen[campaign.id] || false}
                                onOpenChange={(open) => {
                                  setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: open });
                                }}
                              >
                                <DialogContent className="sm:max-w-[425px]">
                                  <DialogHeader>
                                    <DialogTitle>Select Platforms for Auto-Post</DialogTitle>
                                    <DialogDescription>
                                      {campaign.goal === "Blog News" 
                                        ? "Choose which platforms you want to post the blog link to after the blog is generated"
                                        : "Choose which platforms you want to auto-post for this campaign"}
                                    </DialogDescription>
                                  </DialogHeader>
                                    <div className="py-4 space-y-3">
                                      {campaign.platforms.map((platform: string) => {
                                      const platformKey = platform as keyof typeof ICONS;
                                      const isSelected = (selectedPlatformsForAutoPost[campaign.id] || campaign.autoPostPlatforms || campaign.platforms).includes(platform);
                                      return (
                                        <div key={platform} className="flex items-center space-x-2">
                                          <Checkbox
                                            id={`${campaign.id}-${platform}`}
                                            checked={isSelected}
                                            onCheckedChange={(checked) => {
                                              const current = selectedPlatformsForAutoPost[campaign.id] || campaign.autoPostPlatforms || campaign.platforms;
                                              const updated = checked
                                                ? [...current, platform]
                                                : current.filter((p) => p !== platform);
                                              setSelectedPlatformsForAutoPost({
                                                ...selectedPlatformsForAutoPost,
                                                [campaign.id]: updated,
                                              });
                                            }}
                                          />
                                          <label
                                            htmlFor={`${campaign.id}-${platform}`}
                                            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex items-center gap-2 cursor-pointer"
                                          >
                                            {ICONS[platformKey] && (
                                              <Image
                                                src={ICONS[platformKey]}
                                                width={16}
                                                height={16}
                                                alt={platform}
                                                className="dark:brightness-0 dark:invert"
                                              />
                                            )}
                                            {platform.charAt(0).toUpperCase() + platform.slice(1)}
                                          </label>
                                        </div>
                                      );
                                    })}
                                  </div>
                                  <DialogFooter>
                                    <Button
                                      variant="outline"
                                      onClick={() => {
                                        setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: false });
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                    <Button
                                      onClick={() => {
                                        const platforms = selectedPlatformsForAutoPost[campaign.id] || campaign.autoPostPlatforms || campaign.platforms;
                                        if (platforms.length === 0) {
                                          toast.error("Please select at least one platform");
                                          return;
                                        }
                                        setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: false });
                                        setIsTimePickerOpen({ ...isTimePickerOpen, [campaign.id]: true });
                                      }}
                                    >
                                      Continue
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              {/* Disconnected social accounts warning */}
                              <Dialog
                                open={disconnectedPlatformsWarning?.campaignId === campaign.id}
                                onOpenChange={(open) => {
                                  if (!open) setDisconnectedPlatformsWarning(null);
                                }}
                              >
                                <DialogContent className="sm:max-w-[425px]">
                                  <DialogHeader>
                                    <DialogTitle>Connect your social accounts</DialogTitle>
                                    <DialogDescription>
                                      To enable auto-posting for this campaign, connect the accounts below.
                                    </DialogDescription>
                                  </DialogHeader>
                                  <div className="py-3 space-y-2">
                                    {/* All campaign platforms — connected ones shown as ✓, missing ones as ✗ */}
                                    {[
                                      ...(disconnectedPlatformsWarning?.disconnected ?? []),
                                      ...(disconnectedPlatformsWarning?.connected ?? []),
                                    ]
                                      .sort((a, b) => {
                                        const aConnected = disconnectedPlatformsWarning?.connected.includes(a);
                                        const bConnected = disconnectedPlatformsWarning?.connected.includes(b);
                                        return (bConnected ? 1 : 0) - (aConnected ? 1 : 0);
                                      })
                                      .map((platform) => {
                                        const platformKey = platform as PlatformId;
                                        const icon = PLATFORM_ICONS[platformKey];
                                        const label = PLATFORM_LABELS[platformKey] ?? (platform.charAt(0).toUpperCase() + platform.slice(1));
                                        const isConnected = disconnectedPlatformsWarning?.connected.includes(platform);
                                        return (
                                          <div
                                            key={platform}
                                            className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm ${isConnected ? "bg-muted/50" : "border border-destructive/30 bg-destructive/5"}`}
                                          >
                                            <div className="flex items-center gap-2 font-medium">
                                              {icon && (
                                                <Image
                                                  src={icon}
                                                  width={16}
                                                  height={16}
                                                  alt={label}
                                                  className="dark:brightness-0 dark:invert"
                                                />
                                              )}
                                              {label}
                                            </div>
                                            {isConnected ? (
                                              <span className="text-xs text-green-600 font-medium">Connected ✓</span>
                                            ) : (
                                              <span className="text-xs text-destructive font-medium">Not connected</span>
                                            )}
                                          </div>
                                        );
                                      })}
                                  </div>
                                  <DialogFooter className="flex-col gap-2 sm:flex-col">
                                    <Button
                                      className="w-full"
                                      onClick={() => {
                                        setDisconnectedPlatformsWarning(null);
                                        router.push("/dashboard/settings");
                                      }}
                                    >
                                      Connect Accounts
                                    </Button>
                                    {(disconnectedPlatformsWarning?.connected.length ?? 0) > 0 && (
                                      <Button
                                        variant="outline"
                                        className="w-full"
                                        onClick={() => {
                                          const connectedPlatforms = disconnectedPlatformsWarning!.connected;
                                          setSelectedPlatformsForAutoPost({
                                            ...selectedPlatformsForAutoPost,
                                            [campaign.id]: connectedPlatforms,
                                          });
                                          setDisconnectedPlatformsWarning(null);
                                          setIsTimePickerOpen({ ...isTimePickerOpen, [campaign.id]: true });
                                        }}
                                      >
                                        Continue with connected only
                                      </Button>
                                    )}
                                    <Button
                                      variant="ghost"
                                      className="w-full"
                                      onClick={() => setDisconnectedPlatformsWarning(null)}
                                    >
                                      Cancel
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <TimePickerDialog
                                value={campaign.autoPostTime || undefined}
                                timezone={(campaign.blogNewsMetadata as any)?.timezone || campaignTimezones[campaign.id] || "America/New_York"}
                                open={isTimePickerOpen[campaign.id] || false}
                                onOpenChange={(open) => {
                                  setIsTimePickerOpen({ ...isTimePickerOpen, [campaign.id]: open });
                                }}
                                onTimezoneChange={(tz) => {
                                  setCampaignTimezones({ ...campaignTimezones, [campaign.id]: tz });
                                }}
                                onConfirm={async (time, timezone) => {
                                  if (!time) return;
                                  if (!campaign.startDate) {
                                    toast.error("Please set a start date first");
                                    return;
                                  }
                                  
                                  const selectedTimezone = timezone || campaignTimezones[campaign.id] || "America/New_York";
                                  
                                  // Handle Blog News campaigns differently
                                  if (campaign.goal === "Blog News") {
                                    // Get platforms from campaign metadata or use selected platforms
                                    const blogNewsMetadata = campaign.blogNewsMetadata as { 
                                      topics?: string[]; 
                                      angles?: string[]; 
                                      webhook?: string; 
                                      platforms?: string[]; 
                                      timezone?: string;
                                      targetAudience?: string;
                                      productRelated?: boolean;
                                    } | null;
                                    const platformsToUse = selectedPlatformsForAutoPost[campaign.id] || 
                                                          blogNewsMetadata?.platforms || 
                                                          campaign.platforms || 
                                                          [];
                                    
                                    if (platformsToUse.length === 0) {
                                      toast.error("Please select at least one platform");
                                      setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true });
                                      return;
                                    }

                                    // The server enables Auto Post only after scheduling succeeds atomically.
                                    // Schedule tasks instead of posts
                                    scheduleCampaignTasks.mutate(
                                      {
                                        campaignId: campaign.id,
                                        projectId: campaign.projectId,
                                        autoPostTime: time,
                                        timezone: selectedTimezone,
                                        platforms: platformsToUse,
                                      },
                                      {
                                        onSuccess: (result) => {
                                          if (result.success && campaign.startDate) {
                                            setScheduleSuccess({
                                              campaignName: campaign.name || "Campaign",
                                              campaignId: campaign.id,
                                              projectId: campaign.projectId,
                                              platforms: platformsToUse,
                                              startDate: campaign.startDate,
                                              autoPostTime: time,
                                              timezone: selectedTimezone,
                                              scheduledCount: result.scheduledCount,
                                              totalDays: (campaign.chats as any[])?.length ?? campaign.totalDays ?? 0,
                                              isBlogNews: true,
                                            });
                                          }
                                        },
                                      }
                                    );
                                  } else {
                                    // Get selected platforms from state or use saved ones
                                    const platformsToUse = selectedPlatformsForAutoPost[campaign.id] || campaign.autoPostPlatforms || campaign.platforms;
                                    
                                    if (platformsToUse.length === 0) {
                                      toast.error("Please select at least one platform");
                                      setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true });
                                      return;
                                    }

                                    // The server enables Auto Post only after scheduling succeeds atomically.
                                    // Schedule posts
                                    scheduleCampaignPosts.mutate(
                                      {
                                        campaignId: campaign.id,
                                        projectId: campaign.projectId,
                                        autoPostTime: time,
                                        timezone: selectedTimezone,
                                        platforms: platformsToUse,
                                      },
                                      {
                                        onSuccess: (result) => {
                                          if (result.success && campaign.startDate) {
                                            setScheduleSuccess({
                                              campaignName: campaign.name || "Campaign",
                                              campaignId: campaign.id,
                                              projectId: campaign.projectId,
                                              platforms: platformsToUse,
                                              startDate: campaign.startDate,
                                              autoPostTime: time,
                                              timezone: selectedTimezone,
                                              scheduledCount: result.scheduledCount,
                                              totalDays: (campaign.chats as any[])?.length ?? campaign.totalDays ?? 0,
                                              isBlogNews: false,
                                            });
                                          }
                                        },
                                      }
                                    );
                                  }
                                }}
                              />
                              {/* Blog News uses the scheduled pipeline per day, not bulk social generateChat */}
                              {campaign.goal !== "Blog News" && !isSourceSpecificGoal(campaign.goal) && !hasGeneratedContent && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  data-campaign-mini-tour="generate"
                                  data-campaign-mini-tour-campaign-id={campaign.id}
                                  aria-label="AI generate campaign content"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      const selectedCampaignPlanner = campaignPlanner.find(goal => goal.goal.toLowerCase() === campaign.goal.toLowerCase());
                                      if (!selectedCampaignPlanner) {
                                        toast.error("Failed to find plan");
                                        return;
                                      }
                                      const intensityPlans = selectedCampaignPlanner.intensityPlans.find(p => p.targetAudience.toLowerCase() === campaign.targetAudience.toLowerCase());
                                      if (!intensityPlans) {
                                        toast.error("Failed to find plan");
                                        return;
                                      }
                                      const requiredCoins = intensityPlans.data.length * campaign.platforms.length;
                                      const userCoins = session?.user?.remainingChatGenerations || 0;
                                      
                                      if (userCoins < requiredCoins) {
                                        toast.error(`You need ${requiredCoins} coins to regenerate all content. You have ${userCoins} coins.`);
                                        return;
                                      }
                                      
                                      const yes = await confirm({
                                        title: "Regenerate all contents for this campaign?",
                                        description: `Regenerating content will use your ${requiredCoins} coins`
                                      });
                                      if (!yes) return;

                                      const plan = { ...intensityPlans, goal: selectedCampaignPlanner.goal };

                                      const d = await campaignPlannerMutation.mutateAsync({
                                        id: campaign.id,
                                        projectId: projectId as string,
                                        campaignName: campaign.name || "",
                                        plan,
                                        platforms: campaign.platforms
                                      });

                                      for (const chat of (d?.data?.chats || [])) {
                                        if (chat.status === "PENDING") {
                                          await generateChat(projectId as string, campaign.id, chat.day, chat.title);
                                          await sleep(2000);
                                          campaignPlannerData.refetch();
                                          // Clear loaded chats cache for this campaign
                                          setLoadedChats(prev => {
                                            const next = { ...prev };
                                            delete next[campaign.id];
                                            return next;
                                          });
                                        }
                                      }
                                    } catch { }
                                  }}
                                >
                                  <Sparkles className="h-4 w-4 mr-1" />
                                </Button>
                              )}
                              <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); openCampaignStartDateSettings(campaign.id) }}><Settings /></Button>
                            </div>
                          </div>

                          <span className="ml-2 text-sm text-gray-500">{isOpen ? <ChevronUp /> : <ChevronDown />}</span>
                        </div>
                      </button>
                    </div>

                    <div>
                      {isOpen && (
                        <>
                          {/* Campaign Analytics: only when project has 1+ scheduled or 3+ successful posts */}
                          {analyticsEligible && (
                            <div className="ml-0 md:ml-32 px-4 mb-6">
                              <CampaignAnalyticsSummary campaignId={campaign.id} />
                            </div>
                          )}

                          <div className="flex ml-0 md:ml-32 px-4">
                            <Button variant="ghost" size="sm" onClick={() => setShowPast(!showPast)} className="w-full rounded-lg border mb-5">
                              {showPast ? "Hide Past Days" : "Show Past Days"}
                              <ChevronsUpDown />
                            </Button>
                          </div>

                          <div className="relative">
                            {/* Vertical Line */}
                            <div className="absolute hidden md:block left-5 top-0 bottom-0 w-1 bg-gray-300 z-0" />

                            {campaign.chats.map((timeline: any, id: number) => {
                              const futureDate = new Date(baseDate.getTime() + (timeline.day - 1) * 86400000);
                              futureDate.setHours(0, 0, 0, 0);

                              const isToday = !!campaign.startDate && futureDate.toDateString() === today.toDateString();
                              const isPast = !!campaign.startDate && futureDate < today;
                              // To calculate next latest upcoming day to highlight the date
                              const isFirstUpcoming = !!campaign.startDate && !isPast && timeline.day === firstUpcomingDay;
                              const isHighlighted = isToday || isFirstUpcoming;

                              if (isPast && !showPast) return null;

                              return (
                                <div className="flex items-center flex-grow px-4 py-2 gap-4" key={id}>
                                  <div className={`absolute hidden md:block left-3.5 h-4 w-4 rounded-full ${isToday ? "bg-primary" : "bg-gray-400"}`} />
                                  <div className="hidden md:flex items-center justify-end gap-4 min-w-28">
                                    <div className="flex flex-col items-center justify-end">
                                      <span className={`text-sm font-semibold ${isHighlighted ? "text-primary" : "text-gray-600"}`}>
                                        {campaign.startDate ? futureDate.toLocaleDateString("en-US", { weekday: "long" }) : `Day ${timeline.day}`}
                                      </span>
                                      <span className="text-xs text-muted-foreground">
                                        {campaign.startDate ? futureDate.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Unscheduled"}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Content Cards Right Column */}
                                  <div className="w-full">
                                    <Dialog>
                                      <div
                                        className={`border p-4 rounded-lg cursor-pointer gap-2 flex-row flex justify-between relative`}
                                      >
                                        {/* Background bar based on completion ratio */}
                                        {campaign.goal !== "Blog News" && (
                                          <div
                                            className="absolute left-0 top-0 h-full bg-green-200 z-0 transition-all duration-300 rounded-s-lg"
                                            style={{ width: timeline.completed ? '100%' : `${(Object.values(timeline.tickMark || {}).filter(Boolean).length / Math.max(Object.keys(timeline.contents || {}).length, 1)) * 100}%` }}
                                          />
                                        )}

                                        {/* Main content stays above the background */}
                                        <div className="relative z-10 flex gap-2 items-center w-full">
                                          {campaign.goal !== "Blog News" && (
                                            <div className="flex justify-end items-center gap-2">
                                              <CampaignCheckButton campaign={campaign!} timeline={timeline!} />
                                            </div>
                                          )}
                                          <DialogTrigger asChild>
                                            <div className="flex flex-row gap-1 flex-grow text-sm sm:text-base">
                                              <p className={`block md:hidden font-medium ${isHighlighted ? 'text-primary' : 'text-gray-600'}`}>
                                                {campaign.startDate ? futureDate.toLocaleDateString("en-US", {
                                                  month: "short",
                                                  day: "numeric",
                                                }) : `Day ${timeline.day}`}:
                                              </p>
                                              <p>{timeline.title || (campaign.goal === "Blog News" ? `Blog for ${campaign.startDate ? futureDate.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Unscheduled"}` : '')}</p>
                                            </div>
                                          </DialogTrigger>
                                        </div>
                                        <div className="flex justify-end">
                                          {campaign.goal === "Blog News" ? (
                                            /* With auto-post on, each day runs on its schedule via the blog pipeline — no per-day manual trigger */
                                            !campaign.autoPostEnabled ? (
                                              <Button
                                                variant="outline"
                                                size="sm"
                                                className="border-dashed border-primary"
                                                onClick={async () => {
                                                  const { getBlogNewsMetadataFromCampaign } = await import("@/backend-apis/campaign-planner/blog-news");
                                                  const metadata = await getBlogNewsMetadataFromCampaign(campaign.id);

                                                  if (!metadata) {
                                                    toast.error("Blog News metadata not found. This campaign may have been created before metadata storage was implemented. Please recreate the campaign with topics, angles, and webhook URL.");
                                                    return;
                                                  }

                                                  if (!metadata.topics || metadata.topics.length === 0) {
                                                    toast.error("Topics are missing from campaign metadata. Please recreate the campaign.");
                                                    return;
                                                  }
                                                  if (!metadata.angles || metadata.angles.length === 0) {
                                                    toast.error("Angles are missing from campaign metadata. Please recreate the campaign.");
                                                    return;
                                                  }
                                                  if (!metadata.webhook || !metadata.webhook.trim()) {
                                                    toast.error("Webhook URL is missing from campaign metadata. Please recreate the campaign with a webhook URL.");
                                                    return;
                                                  }

                                                  const yes = await confirm({
                                                    title: `Generate blog for Day ${timeline.day}?`,
                                                    description: `This will fetch an article and generate a blog with the selected angles.\nThis will use 3 coins.`
                                                  });
                                                  if (!yes) return;

                                                  generateBlogNews.mutate(
                                                    {
                                                      campaignId: campaign.id,
                                                      day: timeline.day,
                                                      topics: metadata.topics,
                                                      angles: metadata.angles,
                                                      webhook: metadata.webhook,
                                                    },
                                                    {
                                                      onSuccess: (result) => {
                                                        if (!result.success && result.insufficientCoins) {
                                                          handleCoinsFinished();
                                                        }
                                                      },
                                                    }
                                                  );
                                                }}
                                                loading={Boolean(generateBlogNews.isPending && generateBlogNews.variables?.day === timeline.day)}
                                                disabled={generateBlogNews.isPending}
                                              >
                                                <Sparkles className="h-4 w-4" />
                                              </Button>
                                            ) : null
                                          ) : (
                                            // Regular campaign buttons
                                            <>
                                              {
                                                timeline.status === "PENDING" && campaign.goal === CONNECTED_DATA_GOAL ? (
                                                  <span className="text-xs text-muted-foreground">Fetched at publish time</span>
                                                ) : timeline.status === "PENDING" ?
                                                  <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="border-dashed border-primary"
                                                    onClick={async () => {
                                                      const yes = await confirm({
                                                        title: `Generating content for this day will use ${campaign.platforms.length} coins.`,
                                                        description: ''
                                                      });
                                                      if (!yes) return;
                                                      generateChat(projectId as string, campaign.id, timeline.day, timeline.title);
                                                    }}
                                                    loading={Boolean(chatLoading && chatLoading.campaignId === campaign.id && timeline.day === chatLoading.day)}
                                                    disabled={generate.isPending}
                                                  >
                                                    <Sparkles className="h-4 w-4" />
                                                  </Button>
                                                  : campaign.goal === CONNECTED_DATA_GOAL ? null :
                                                  <CampaignVideoButton projectId={projectId as string} campaign={campaign!} timeline={timeline!} />
                                              }
                                            </>
                                          )}
                                        </div>
                                      </div>
                                      <DialogContent className="grid md:grid-cols-2 gap-4 max-h-[80vh] overflow-y-auto sm:max-w-[90vw] lg:max-w-[1000px] p-5 sm:p-8 scrollbar-none">
                                        {/* Connected data is materialized from the verified live source and is read-only here. */}
                                        {campaign.goal === CONNECTED_DATA_GOAL ? (
                                          <div className="md:col-span-2 space-y-3">
                                            <DialogTitle>RemoteWorkFromAnywhere · Day {timeline.day}</DialogTitle>
                                            <p className="text-sm text-muted-foreground">A fresh, eligible listing is selected at the scheduled time. No generated or edited job claims.</p>
                                            {Object.entries((timeline.contents || {}) as Record<string,string>).filter(([,value])=>!!value).map(([platform,value])=><Card key={platform}><CardHeader><CardTitle>{platform}</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm">{value}</p></CardContent></Card>)}
                                            {Object.keys(timeline.contents||{}).length===0&&<p>Waiting for a fresh source record.</p>}
                                          </div>
                                        ) : campaign.goal === "Blog News" ? (
                                          <BlogNewsDayContent 
                                            campaignId={campaign.id}
                                            day={timeline.day}
                                            retryWebhook={retryWebhook}
                                          />
                                        ) : (
                                          <>
                                            {/* TikTok Video Link Card */}
                                            {campaign.platforms.includes('tiktok') && (
                                              <Card className="rounded-lg border mb-5">
                                                <CardHeader className="flex justify-between items-center flex-row">
                                                  <CardTitle>TikTok</CardTitle>
                                                </CardHeader>
                                                <CardContent className="text-sm text-muted-foreground flex flex-col items-center justify-center py-8">
                                                  <VideoIcon className="w-12 h-12 mb-4 text-muted-foreground/50" />
                                                  <p className="mb-4 text-center">Create a video for TikTok</p>
                                                  <Button asChild variant="outline">
                                                    <Link href={`/project/${projectId}/video?campaignId=${campaign.id}&day=${timeline.day}`}>
                                                      Generate Video →
                                                    </Link>
                                                  </Button>
                                                </CardContent>
                                              </Card>
                                            )}
                                            {/* Instagram Image Card - Instagram content is rendered as image, not text */}
                                            {campaign.platforms.includes('instagram') && (timeline.media as Record<string, string>)?.instagram && (() => {
                                              const instagramScheduledInfo = (timeline.scheduledPlatforms as Record<string, { scheduledPostId: string; scheduledDate: Date; status: string }>)?.instagram;
                                              const isInstagramScheduled = !!instagramScheduledInfo;
                                              const instagramMedia = (timeline.media as Record<string, string>).instagram; // Signed URL for display
                                              const instagramMediaKey = (timeline.mediaKeys as Record<string, string>)?.instagram || instagramMedia; // S3 key for scheduling
                                              return (
                                              <Card className={cn("rounded-lg border mb-5", isInstagramScheduled && "border-green-500/50")}>
                                                <div className="flex flex-col gap-0">
                                                  <CardHeader className="flex flex-col gap-2">
                                                    <div className="flex flex-wrap items-center gap-1">
                                                      <RewriteWithAIDialog
                                                        isPending={rewriteWithAI.isPending}
                                                        disabled={!session?.user?.id}
                                                        fullWidth={false}
                                                        onRewrite={async (prompt) => {
                                                          if (!session?.user?.id) {
                                                            toast.error("Please log in to rewrite content");
                                                            return;
                                                          }
                                                          const instagramText = (timeline.contents as Record<string, string>)?.instagram || "";
                                                          if (!instagramText) {
                                                            toast.error("No content to rewrite");
                                                            return;
                                                          }
                                                          const result = await rewriteWithAI.mutateAsync({
                                                            userId: session.user.id,
                                                            content: instagramText,
                                                            prompt: prompt || undefined,
                                                          });
                                                          if (result.success && result.rewrittenContent) {
                                                            await editContent.mutateAsync({
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                              platform: "instagram",
                                                              content: result.rewrittenContent,
                                                              scheduledPostId: instagramScheduledInfo?.scheduledPostId,
                                                            });
                                                            setLoadedChats(prev => {
                                                              const next = { ...prev };
                                                              delete next[campaign.id];
                                                              return next;
                                                            });
                                                            toast.success("Content rewritten for Instagram");
                                                          }
                                                        }}
                                                      />
                                                      <NewImageButton
                                                        isTextCardPending={generateTextCardImage.isPending}
                                                        isAIImagePending={generateAIImage.isPending}
                                                        disabled={!session?.user?.id}
                                                        hasExistingImage={!!instagramMedia}
                                                        fullWidth={false}
                                                        onTextCard={async () => {
                                                          if (!session?.user?.id) {
                                                            toast.error("Please log in to generate images");
                                                            return;
                                                          }
                                                          const contentToUse = (timeline.contents as Record<string, string>)?.instagram || project.description || project.name || "Instagram post";
                                                          const result = await generateTextCardImage.mutateAsync({
                                                            content: contentToUse,
                                                            userId: session.user.id,
                                                            campaignId: campaign.id,
                                                            day: timeline.day,
                                                          });
                                                          if (result.success && result.mediaKey) {
                                                            const instagramText = (timeline.contents as Record<string, string>)?.instagram || "";
                                                            await editContent.mutateAsync({
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                              platform: "instagram",
                                                              content: instagramText,
                                                              media: result.mediaKey,
                                                              scheduledPostId: instagramScheduledInfo?.scheduledPostId,
                                                            });
                                                            setLoadedChats(prev => {
                                                              const next = { ...prev };
                                                              delete next[campaign.id];
                                                              return next;
                                                            });
                                                            toast.success("Image generated for Instagram");
                                                          }
                                                        }}
                                                        onAIImage={async () => {
                                                          if (!session?.user?.id) {
                                                            toast.error("Please log in to generate images");
                                                            return;
                                                          }
                                                          const contentToUse = (timeline.contents as Record<string, string>)?.instagram || project.description || project.name || "Instagram post";
                                                          const result = await generateAIImage.mutateAsync({
                                                            content: contentToUse,
                                                            userId: session.user.id,
                                                            campaignId: campaign.id,
                                                            day: timeline.day,
                                                            platform: "instagram",
                                                          });
                                                          if (result.success && result.mediaKey) {
                                                            const instagramText = (timeline.contents as Record<string, string>)?.instagram || "";
                                                            await editContent.mutateAsync({
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                              platform: "instagram",
                                                              content: instagramText,
                                                              media: result.mediaKey,
                                                              scheduledPostId: instagramScheduledInfo?.scheduledPostId,
                                                            });
                                                            setLoadedChats(prev => {
                                                              const next = { ...prev };
                                                              delete next[campaign.id];
                                                              return next;
                                                            });
                                                            toast.success("Image generated for Instagram");
                                                          }
                                                        }}
                                                      />
                                                      <Button variant="ghost" size="icon"
                                                        onClick={() => {
                                                          const instagramText = (timeline.contents as Record<string, string>)?.instagram || "";
                                                          setEditedContent({ ...editedContent, instagram: instagramText });
                                                          setEditingPlatform('instagram');
                                                        }}
                                                      >
                                                        <Pencil />
                                                      </Button>
                                                      <Button variant="ghost" size="icon" onClick={() => {
                                                        navigator.clipboard.writeText(instagramMedia);
                                                        toast.success("Instagram media URL copied");
                                                      }}>
                                                        <CopyIcon />
                                                      </Button>
                                                      <PostToWall
                                                        content=""
                                                        platform="instagram"
                                                        projectId={project.id}
                                                        prompt=""
                                                      />
                                                      {(() => {
                                                        const platformUrl = project.platformUrls?.["instagram" as keyof typeof project.platformUrls];
                                                        if (!platformUrl) return null;
                                                        return (
                                                          <Button variant="ghost" size="icon" asChild>
                                                            <Link href={String(platformUrl)} target="_blank" rel="noopener noreferrer">
                                                              <Image src={ICONS.instagram} alt="instagram" width={16} height={16} className="dark:brightness-0 dark:invert" />
                                                            </Link>
                                                          </Button>
                                                        );
                                                      })()}
                                                      <SavePlatformCard
                                                        platform="instagram"
                                                        projectId={project.id}
                                                        timelineDay={timeline.day}
                                                      />
                                                      <AutoPost platform="instagram" content="" projectId={project.id} mediaUrl={instagramMediaKey} campaignId={campaign.id} day={timeline.day} />
                                                      <Checkbox
                                                        checked={(timeline.tickMark as Record<string, boolean>)?.instagram || false}
                                                        onCheckedChange={async (checked) => {
                                                          toggleTickMark.mutateAsync({
                                                            campaignId: campaign.id,
                                                            day: timeline.day,
                                                            platform: "instagram",
                                                            tick: Boolean(checked)
                                                          })
                                                        }}
                                                        disabled={campaignPlannerData.isLoading || toggleTickMark.isPending}
                                                      />
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                      <CardTitle>Instagram</CardTitle>
                                                      {isInstagramScheduled && (
                                                        <Badge variant="outline" className="text-xs text-green-600 border-green-500/50 whitespace-nowrap">
                                                          <Clock className="w-3 h-3 mr-1" />
                                                          Scheduled
                                                        </Badge>
                                                      )}
                                                    </div>
                                                  </CardHeader>
                                                </div>
                                                <CardContent className="text-sm text-muted-foreground">
                                                  {editingPlatform === 'instagram' ? (
                                                    <div className="flex flex-col gap-4">
                                                      {/* Text content editor - full width */}
                                                      <div className="flex flex-col gap-2">
                                                        <label className="text-xs font-medium text-muted-foreground">Text Content (appears on image)</label>
                                                        <textarea
                                                          className="w-full border p-2 rounded text-black"
                                                          rows={6}
                                                          value={editedContent.instagram ?? ""}
                                                          onChange={(e) => setEditedContent({ ...editedContent, instagram: e.target.value })}
                                                          placeholder="Enter the text that will appear on the Instagram image..."
                                                        />
                                                      </div>
                                                      
                                                      {/* Buttons on left, Image preview on right */}
                                                      <div className="flex gap-4 items-start">
                                                        {/* Left side: Buttons */}
                                                        <div className="flex-1 flex flex-col gap-2">
                                                          <RewriteWithAIDialog
                                                            isPending={rewriteWithAI.isPending}
                                                            disabled={!session?.user?.id}
                                                            fullWidth
                                                            onRewrite={async (prompt) => {
                                                              if (!session?.user?.id) {
                                                                toast.error("Please log in to rewrite content");
                                                                return;
                                                              }
                                                              const contentToRewrite = editedContent.instagram || (timeline.contents as Record<string, string>)?.instagram || "";
                                                              if (!contentToRewrite) {
                                                                toast.error("No content to rewrite");
                                                                return;
                                                              }
                                                              const result = await rewriteWithAI.mutateAsync({
                                                                userId: session.user.id,
                                                                content: contentToRewrite,
                                                                prompt: prompt || undefined,
                                                              });
                                                              if (result.success && result.rewrittenContent) {
                                                                setEditedContent({ ...editedContent, instagram: result.rewrittenContent });
                                                              }
                                                            }}
                                                          />
                                                          <NewImageButton
                                                            isTextCardPending={generateTextCardImage.isPending}
                                                            isAIImagePending={generateAIImage.isPending}
                                                            disabled={!session?.user?.id}
                                                            hasExistingImage={!!(editedMediaKey.instagram || editedMediaSignedUrl.instagram || instagramMedia)}
                                                            onTextCard={async () => {
                                                              if (!session?.user?.id) {
                                                                toast.error("Please log in to generate images");
                                                                return;
                                                              }
                                                              const contentToUse = editedContent.instagram || (timeline.contents as Record<string, string>)?.instagram || project.description || project.name || "Instagram post";
                                                              const result = await generateTextCardImage.mutateAsync({
                                                                content: contentToUse,
                                                                userId: session.user.id,
                                                                campaignId: campaign.id,
                                                                day: timeline.day,
                                                              });
                                                              if (result.success && result.mediaKey) {
                                                                setEditedMediaKey({ ...editedMediaKey, instagram: result.mediaKey });
                                                                if (result.previewUrl) {
                                                                  setEditedMediaSignedUrl({ ...editedMediaSignedUrl, instagram: result.previewUrl });
                                                                }
                                                              }
                                                            }}
                                                            onAIImage={async () => {
                                                              if (!session?.user?.id) {
                                                                toast.error("Please log in to generate images");
                                                                return;
                                                              }
                                                              const contentToUse = editedContent.instagram || (timeline.contents as Record<string, string>)?.instagram || project.description || project.name || "Instagram post";
                                                              const result = await generateAIImage.mutateAsync({
                                                                content: contentToUse,
                                                                userId: session.user.id,
                                                                campaignId: campaign.id,
                                                                day: timeline.day,
                                                                platform: "instagram",
                                                              });
                                                              if (result.success && result.mediaKey) {
                                                                setEditedMediaKey({ ...editedMediaKey, instagram: result.mediaKey });
                                                                if (result.previewUrl) {
                                                                  setEditedMediaSignedUrl({ ...editedMediaSignedUrl, instagram: result.previewUrl });
                                                                }
                                                              }
                                                            }}
                                                          />
                                                          <UploadImageButton
                                                            isPending={uploadMedia.isPending}
                                                            disabled={!session?.user?.id}
                                                            hasExistingImage={!!(editedMediaKey.instagram || editedMediaSignedUrl.instagram || instagramMedia)}
                                                            onUpload={async (file) => {
                                                              const key = await uploadMedia.mutateAsync({
                                                                file,
                                                                campaignId: campaign.id,
                                                                day: timeline.day,
                                                                platform: "instagram",
                                                              });
                                                              setEditedMediaKey({ ...editedMediaKey, instagram: key });
                                                              // Create local preview
                                                              const previewUrl = URL.createObjectURL(file);
                                                              setEditedMediaSignedUrl({ ...editedMediaSignedUrl, instagram: previewUrl });
                                                            }}
                                                          />
                                                        </div>
                                                        
                                                        {/* Right side: Image preview (smaller, clickable) */}
                                                        <Dialog>
                                                          <DialogTrigger asChild>
                                                            <div className="w-24 h-24 flex-shrink-0 cursor-pointer hover:opacity-80 transition-opacity rounded overflow-hidden border">
                                                              <ViewMedia post={{ media: editedMediaSignedUrl.instagram || instagramMedia }} showMedia />
                                                            </div>
                                                          </DialogTrigger>
                                                          <DialogContent className="max-w-3xl p-4" aria-describedby={undefined}>
                                                            <DialogHeader>
                                                              <DialogTitle>Image Preview</DialogTitle>
                                                            </DialogHeader>
                                                            <div className="flex justify-center">
                                                              {/* eslint-disable-next-line @next/next/no-img-element */}
                                                              <img src={editedMediaSignedUrl.instagram || instagramMedia} alt="Instagram post" className="max-h-[70vh] w-auto rounded" />
                                                            </div>
                                                          </DialogContent>
                                                        </Dialog>
                                                      </div>
                                                      
                                                      {/* Image options - keeping existing regenerate button for backward compat */}
                                                      <div className="flex flex-col gap-3 hidden">
                                                        <div className="flex items-center gap-2">
                                                          <Button
                                                            variant="outline"
                                                            size="sm"
                                                            disabled={generateTextCardImage.isPending}
                                                            loading={generateTextCardImage.isPending}
                                                            onClick={async () => {
                                                              if (!session?.user?.id) {
                                                                toast.error("Please log in to regenerate images");
                                                                return;
                                                              }
                                                              // Use the edited content (or saved content as fallback)
                                                              const contentToUse = editedContent.instagram || (timeline.contents as Record<string, string>)?.instagram || project.description || project.name || "Instagram post";
                                                              const result = await generateTextCardImage.mutateAsync({
                                                                content: contentToUse,
                                                                userId: session.user.id,
                                                                campaignId: campaign.id,
                                                                day: timeline.day,
                                                              });
                                                              if (result.success && result.mediaKey) {
                                                                setEditedMediaKey({ ...editedMediaKey, instagram: result.mediaKey });
                                                                if (result.previewUrl) {
                                                                  setEditedMediaSignedUrl({ ...editedMediaSignedUrl, instagram: result.previewUrl });
                                                                }
                                                              }
                                                            }}
                                                            title="Regenerate Image (Free - new random style)"
                                                          >
                                                            <RefreshCw className="h-4 w-4 mr-2" />
                                                            Regenerate Image
                                                          </Button>
                                                          <span className="text-xs text-muted-foreground">(Free - uses text above)</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                          <UploadMediaToCampaignChat
                                                            campaignId={campaign.id}
                                                            day={timeline.day}
                                                            platform="instagram"
                                                            media={editedMediaKey.instagram || instagramMedia}
                                                            mediaPreviewUrl={editedMediaSignedUrl.instagram}
                                                            onMediaUploaded={(key) => {
                                                              setEditedMediaKey({ ...editedMediaKey, instagram: key });
                                                              setEditedMediaSignedUrl({ ...editedMediaSignedUrl, instagram: "" });
                                                            }}
                                                          />
                                                          <span className="text-xs text-muted-foreground">Or upload custom image</span>
                                                        </div>
                                                      </div>
                                                      
                                                      <div className="flex gap-2 justify-end">
                                                        <Button variant="secondary" size="sm" onClick={() => { setEditingPlatform(null); setEditedContent({}); setEditedMediaKey({}); setEditedMediaSignedUrl({}); }}>
                                                          Cancel
                                                        </Button>
                                                        <Button size="sm" onClick={() => handleSave(campaign.id, timeline.day, "instagram", instagramScheduledInfo?.scheduledPostId)} loading={editContent.isPending}>
                                                          Save
                                                        </Button>
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <Dialog>
                                                      <DialogTrigger asChild>
                                                        <div className="aspect-square max-w-[400px] mx-auto cursor-pointer hover:opacity-90 transition-opacity">
                                                          <ViewMedia post={{ media: instagramMedia }} showMedia />
                                                        </div>
                                                      </DialogTrigger>
                                                      <DialogContent className="max-w-3xl">
                                                        <DialogHeader>
                                                          <DialogTitle>Instagram Image</DialogTitle>
                                                        </DialogHeader>
                                                        <div className="flex justify-center">
                                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                                          <img src={instagramMedia} alt="Instagram post" className="max-h-[70vh] w-auto rounded" />
                                                        </div>
                                                      </DialogContent>
                                                    </Dialog>
                                                  )}
                                                </CardContent>
                                              </Card>
                                            );
                                            })()}
                                            {timeline.contents && (Object.entries(timeline.contents) as ["x" | "facebook" | "linkedin" | "threads" | "reddit" | "instagram", string][]).filter(([platform]) => platform !== 'instagram').map(([platform, text]) => {
                                              const resolvedText = applyPlaceholders(text, projectPlaceholders);
                                              const scheduledInfo = (timeline.scheduledPlatforms as Record<string, { scheduledPostId: string; scheduledDate: Date; status: string }>)?.[platform];
                                              const isScheduled = !!scheduledInfo;
                                              // Get media for this platform (S3 key for scheduling)
                                              const platformMediaKey = (timeline.mediaKeys as Record<string, string>)?.[platform] || (timeline.media as Record<string, string>)?.[platform];
                                              return (
                                          <Card key={platform} className={cn("rounded-lg border mb-5", isScheduled && "border-green-500/50")}>
                                            <div className="flex flex-col gap-0">
                                              <CardHeader className="flex flex-col gap-2">
                                                <div className="flex flex-wrap items-center gap-1">
                                                  <RewriteWithAIDialog
                                                    isPending={rewriteWithAI.isPending}
                                                    disabled={!session?.user?.id}
                                                    fullWidth={false}
                                                    onRewrite={async (prompt) => {
                                                      if (!session?.user?.id) {
                                                        toast.error("Please log in to rewrite content");
                                                        return;
                                                      }
                                                      if (!resolvedText) {
                                                        toast.error("No content to rewrite");
                                                        return;
                                                      }
                                                      const result = await rewriteWithAI.mutateAsync({
                                                        userId: session.user.id,
                                                        content: resolvedText,
                                                        prompt: prompt || undefined,
                                                      });
                                                      if (result.success && result.rewrittenContent) {
                                                        await editContent.mutateAsync({
                                                          campaignId: campaign.id,
                                                          day: timeline.day,
                                                          platform,
                                                          content: result.rewrittenContent,
                                                          scheduledPostId: scheduledInfo?.scheduledPostId,
                                                        });
                                                        setLoadedChats(prev => {
                                                          const next = { ...prev };
                                                          delete next[campaign.id];
                                                          return next;
                                                        });
                                                        toast.success(`Content rewritten for ${platform}`);
                                                      }
                                                    }}
                                                  />
                                                  {PLATFORMS_WITH_MEDIA_SUPPORT.includes(platform as PlatformId) && (
                                                    <NewImageButton
                                                      isTextCardPending={generateTextCardImage.isPending}
                                                      isAIImagePending={generateAIImage.isPending}
                                                      disabled={!session?.user?.id}
                                                      hasExistingImage={!!(timeline.media as Record<string, string>)?.[platform]}
                                                      fullWidth={false}
                                                      onTextCard={async () => {
                                                        if (!session?.user?.id) {
                                                          toast.error("Please log in to generate images");
                                                          return;
                                                        }
                                                        const contentToUse = resolvedText || project.description || project.name || "Social post";
                                                        const result = await generateTextCardImage.mutateAsync({
                                                          content: contentToUse,
                                                          userId: session.user.id,
                                                          campaignId: campaign.id,
                                                          day: timeline.day,
                                                        });
                                                        if (result.success && result.mediaKey) {
                                                          await editContent.mutateAsync({
                                                            campaignId: campaign.id,
                                                            day: timeline.day,
                                                            platform,
                                                            content: resolvedText,
                                                            media: result.mediaKey,
                                                            scheduledPostId: scheduledInfo?.scheduledPostId,
                                                          });
                                                          setLoadedChats(prev => {
                                                            const next = { ...prev };
                                                            delete next[campaign.id];
                                                            return next;
                                                          });
                                                          toast.success(`Image generated for ${platform}`);
                                                        }
                                                      }}
                                                      onAIImage={async () => {
                                                        if (!session?.user?.id) {
                                                          toast.error("Please log in to generate images");
                                                          return;
                                                        }
                                                        const contentToUse = resolvedText || project.description || project.name || "Social post";
                                                        const result = await generateAIImage.mutateAsync({
                                                          content: contentToUse,
                                                          userId: session.user.id,
                                                          campaignId: campaign.id,
                                                          day: timeline.day,
                                                          platform,
                                                        });
                                                        if (result.success && result.mediaKey) {
                                                          await editContent.mutateAsync({
                                                            campaignId: campaign.id,
                                                            day: timeline.day,
                                                            platform,
                                                            content: resolvedText,
                                                            media: result.mediaKey,
                                                            scheduledPostId: scheduledInfo?.scheduledPostId,
                                                          });
                                                          setLoadedChats(prev => {
                                                            const next = { ...prev };
                                                            delete next[campaign.id];
                                                            return next;
                                                          });
                                                          toast.success(`Image generated for ${platform}`);
                                                        }
                                                      }}
                                                    />
                                                  )}
                                                  <Button variant="ghost" size="icon"
                                                    onClick={() => {
                                                      setEditedContent({ ...editedContent, [platform]: text });
                                                      setEditingPlatform(platform);
                                                    }}
                                                  >
                                                    <Pencil />
                                                  </Button>
                                                  <Button variant="ghost" size="icon" onClick={() => copyToClipboard(resolvedText, platform)}>
                                                    <CopyIcon />
                                                  </Button>
                                                  <PostToWall
                                                    content={resolvedText}
                                                    platform={platform}
                                                    projectId={project.id}
                                                    prompt=""
                                                  />
                                                  {(() => {
                                                    const platformUrl = project.platformUrls?.[platform as keyof typeof project.platformUrls];
                                                    const redditFallbackUrl = timeline.subreddit ? `https://www.reddit.com/r/${timeline.subreddit}` : null;
                                                    const finalUrl = platform === "reddit" ? (platformUrl || redditFallbackUrl) : platformUrl;
                                                    if (!finalUrl) return null;
                                                    return (
                                                      <Button variant="ghost" size="icon" asChild>
                                                        <Link href={finalUrl} target="_blank" rel="noopener noreferrer">
                                                          <Image src={ICONS[platform]} alt={platform} width={16} height={16} className="dark:brightness-0 dark:invert" />
                                                        </Link>
                                                      </Button>
                                                    );
                                                  })()}
                                                  <SavePlatformCard
                                                    platform={platform}
                                                    projectId={project.id}
                                                    timelineDay={timeline.day}
                                                  />
                                                  <AutoPost platform={platform} content={resolvedText} projectId={project.id} mediaUrl={platformMediaKey} campaignId={campaign.id} day={timeline.day} />
                                                  <Checkbox
                                                    key={platform}
                                                    checked={(timeline.tickMark as Record<string, boolean>)?.[platform] || false}
                                                    onCheckedChange={async (checked) => {
                                                      toggleTickMark.mutateAsync({
                                                        campaignId: campaign.id,
                                                        day: timeline.day,
                                                        platform: platform,
                                                        tick: Boolean(checked)
                                                      })
                                                    }}
                                                    disabled={campaignPlannerData.isLoading || toggleTickMark.isPending}
                                                  />
                                                </div>
                                                <div className="flex items-center gap-2">
                                                  <CardTitle>{platform.charAt(0).toUpperCase() + platform.slice(1)}</CardTitle>
                                                  {isScheduled && (
                                                    <Badge variant="outline" className="text-xs text-green-600 border-green-500/50 whitespace-nowrap">
                                                      <Clock className="w-3 h-3 mr-1" />
                                                      Scheduled
                                                    </Badge>
                                                  )}
                                                </div>
                                              </CardHeader>
                                              {platform === "reddit" && (
                                                <div className="px-6 flex flex-col gap-1.5">
                                                  {timeline.subreddit && (
                                                    <>
                                                      <span className="text-sm text-muted-foreground">
                                                        {`/r/${timeline.subreddit}`}
                                                      </span>
                                                      {timeline.referencePostContent && (
                                                        <span className="text-sm text-muted-foreground">
                                                          {timeline.referencePostContent ? `${timeline.referencePostContent}...` : ""}
                                                        </span>
                                                      )}
                                                    </>
                                                  )}
                                                  {subredditSuggestions.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5 items-center">
                                                      <span className="text-xs text-muted-foreground">Suggested subreddits:</span>
                                                      {subredditSuggestions.map((sr: string) => (
                                                        <a
                                                          key={sr}
                                                          href={`https://www.reddit.com/r/${sr}`}
                                                          target="_blank"
                                                          rel="noopener noreferrer"
                                                          className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                                                        >
                                                          r/{sr}
                                                        </a>
                                                      ))}
                                                    </div>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                            <CardContent className="text-sm text-muted-foreground" style={{ whiteSpace: "pre-wrap" }}>
                                              {editingPlatform === platform ? (
                                                <div className="flex flex-col gap-4">
                                                  {/* Text content editor - full width */}
                                                  <textarea
                                                    className="w-full border p-2 rounded text-black"
                                                    rows={10}
                                                    value={editedContent[platform] ?? text}
                                                    onChange={(e) => setEditedContent({ ...editedContent, [platform]: e.target.value })}
                                                  />
                                                  
                                                  {/* Buttons on left, Image preview on right (for platforms with media) */}
                                                  <div className="flex gap-4 items-start">
                                                    {/* Left side: Buttons */}
                                                    <div className="flex-1 flex flex-col gap-2">
                                                      <RewriteWithAIDialog
                                                        isPending={rewriteWithAI.isPending}
                                                        disabled={!session?.user?.id}
                                                        fullWidth
                                                        onRewrite={async (prompt) => {
                                                          if (!session?.user?.id) {
                                                            toast.error("Please log in to rewrite content");
                                                            return;
                                                          }
                                                          const contentToUse = editedContent[platform] || text;
                                                          if (!contentToUse) {
                                                            toast.error("No content to rewrite");
                                                            return;
                                                          }
                                                          const result = await rewriteWithAI.mutateAsync({
                                                            userId: session.user.id,
                                                            content: contentToUse,
                                                            prompt: prompt || undefined,
                                                          });
                                                          if (result.success && result.rewrittenContent) {
                                                            setEditedContent({ ...editedContent, [platform]: result.rewrittenContent });
                                                          }
                                                        }}
                                                      />
                                                      {PLATFORMS_WITH_MEDIA_SUPPORT.includes(platform as PlatformId) && (
                                                        <NewImageButton
                                                          isTextCardPending={generateTextCardImage.isPending}
                                                          isAIImagePending={generateAIImage.isPending}
                                                          disabled={!session?.user?.id}
                                                          hasExistingImage={!!(editedMediaKey[platform] || editedMediaSignedUrl[platform] || (timeline.media as Record<string, string>)?.[platform])}
                                                          onTextCard={async () => {
                                                            if (!session?.user?.id) {
                                                              toast.error("Please log in to generate images");
                                                              return;
                                                            }
                                                            const contentToUse = editedContent[platform] || text || project.description || project.name || "Social post";
                                                            const result = await generateTextCardImage.mutateAsync({
                                                              content: contentToUse,
                                                              userId: session.user.id,
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                            });
                                                            if (result.success && result.mediaKey) {
                                                              setEditedMediaKey({ ...editedMediaKey, [platform]: result.mediaKey });
                                                              if (result.previewUrl) {
                                                                setEditedMediaSignedUrl({ ...editedMediaSignedUrl, [platform]: result.previewUrl });
                                                              }
                                                            }
                                                          }}
                                                          onAIImage={async () => {
                                                            if (!session?.user?.id) {
                                                              toast.error("Please log in to generate images");
                                                              return;
                                                            }
                                                            const contentToUse = editedContent[platform] || text || project.description || project.name || "Social post";
                                                            const result = await generateAIImage.mutateAsync({
                                                              content: contentToUse,
                                                              userId: session.user.id,
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                              platform,
                                                            });
                                                            if (result.success && result.mediaKey) {
                                                              setEditedMediaKey({ ...editedMediaKey, [platform]: result.mediaKey });
                                                              if (result.previewUrl) {
                                                                setEditedMediaSignedUrl({ ...editedMediaSignedUrl, [platform]: result.previewUrl });
                                                              }
                                                            }
                                                          }}
                                                        />
                                                      )}
                                                      {PLATFORMS_WITH_MEDIA_SUPPORT.includes(platform as PlatformId) && (
                                                        <UploadImageButton
                                                          isPending={uploadMedia.isPending}
                                                          disabled={!session?.user?.id}
                                                          hasExistingImage={!!(editedMediaKey[platform] || editedMediaSignedUrl[platform] || (timeline.media as Record<string, string>)?.[platform])}
                                                          onUpload={async (file) => {
                                                            const key = await uploadMedia.mutateAsync({
                                                              file,
                                                              campaignId: campaign.id,
                                                              day: timeline.day,
                                                              platform,
                                                            });
                                                            setEditedMediaKey({ ...editedMediaKey, [platform]: key });
                                                            const previewUrl = URL.createObjectURL(file);
                                                            setEditedMediaSignedUrl({ ...editedMediaSignedUrl, [platform]: previewUrl });
                                                          }}
                                                        />
                                                      )}
                                                    </div>
                                                    
                                                    {/* Right side: Image preview (smaller, clickable) - only for platforms with media */}
                                                    {PLATFORMS_WITH_MEDIA_SUPPORT.includes(platform as PlatformId) && (editedMediaSignedUrl[platform] || (timeline.media as Record<string, string>)?.[platform]) && (
                                                      <Dialog>
                                                        <DialogTrigger asChild>
                                                          <div className="w-24 h-24 flex-shrink-0 cursor-pointer hover:opacity-80 transition-opacity rounded overflow-hidden border">
                                                            <ViewMedia post={{ media: editedMediaSignedUrl[platform] || (timeline.media as Record<string, string>)?.[platform] }} showMedia prioritizeImage />
                                                          </div>
                                                        </DialogTrigger>
                                                        <DialogContent className="max-w-3xl p-4" aria-describedby={undefined}>
                                                          <DialogHeader>
                                                            <DialogTitle>Image Preview</DialogTitle>
                                                          </DialogHeader>
                                                          <div className="flex justify-center">
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src={editedMediaSignedUrl[platform] || (timeline.media as Record<string, string>)?.[platform]} alt={`${platform} post`} className="max-h-[70vh] w-auto rounded" />
                                                          </div>
                                                        </DialogContent>
                                                      </Dialog>
                                                    )}
                                                  </div>
                                                  
                                                  <div className="flex gap-2 justify-end">
                                                    <Button variant="secondary" size="sm" onClick={() => { setEditingPlatform(null); setEditedMediaKey({}); setEditedMediaSignedUrl({}); }}>
                                                      Cancel
                                                    </Button>
                                                    <Button size="sm" onClick={() => handleSave(campaign.id, timeline.day, platform, scheduledInfo?.scheduledPostId)} loading={editContent.isPending}>
                                                      Save
                                                    </Button>
                                                  </div>
                                                </div>
                                              ) : (
                                                <>
                                                  {/* When platform has media: show only image (text hidden until edit, like Instagram) */}
                                                  {PLATFORMS_WITH_MEDIA_SUPPORT.includes(platform as PlatformId) && (timeline.media as Record<string, string>)?.[platform] ? (
                                                    <div className="mb-4">
                                                      <Dialog>
                                                        <DialogTrigger asChild>
                                                          <div className="rounded-lg overflow-hidden border bg-muted/30 cursor-pointer hover:opacity-95 transition-opacity max-w-sm">
                                                            <ViewMedia post={{ media: (timeline.media as Record<string, string>)[platform] }} showMedia prioritizeImage />
                                                          </div>
                                                        </DialogTrigger>
                                                        <DialogContent className="max-w-3xl p-4" aria-describedby={undefined}>
                                                          <DialogHeader>
                                                            <DialogTitle>Image Preview</DialogTitle>
                                                          </DialogHeader>
                                                          <div className="flex justify-center">
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src={(timeline.media as Record<string, string>)[platform]} alt={`${platform} post`} className="max-h-[70vh] w-auto rounded" />
                                                          </div>
                                                        </DialogContent>
                                                      </Dialog>
                                                    </div>
                                                  ) : (
                                                    <Markdown>
                                                      {resolvedText
                                                        .split("\n")
                                                        .map(line => line.trim())
                                                        .filter(line => line.length > 0)
                                                        .join("\n\n")}
                                                    </Markdown>
                                                  )}
                                                </>
                                              )}
                                            </CardContent>

                                          </Card>
                                              );
                                            })}
                                          </>
                                        )}
                                      </DialogContent>
                                    </Dialog>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                    {/* </div> */}
                    <Dialog open={isCampaignStartDateSettingsOpen.includes(campaign.id)} onOpenChange={() => closeCampaignStartDateSettings(campaign.id)} key={campaign.id}>
                      <DialogContent onInteractOutside={(e) => {
                          const target = (e as CustomEvent)?.detail?.originalEvent?.target as Element | null;
                          // Clicks on the react-datepicker calendar (portalled outside dialog DOM)
                          // must not close the dialog or the calendar — this lets nav arrows work
                          if (target?.closest?.('.react-datepicker') || target?.closest?.('.react-datepicker-popper')) {
                            e.preventDefault();
                            return;
                          }
                          if (isCalenderOpen.includes(campaign.id)) {
                            e.preventDefault();
                            closeCalendar(campaign.id);
                          }
                        }}>
                        <div className="flex justify-end">
                          <button onClick={() => closeCampaignStartDateSettings(campaign.id)}><X className="size-4" /></button>
                        </div>
                        <div className="flex justify-center items-center gap-8">
                          <div onClick={(e) => e.stopPropagation()}>
                            <ViewCampaignDetails campaign={campaign} />
                          </div>
                          <button
                            className="flex flex-col items-center gap-1 text-red-500 hover:text-red-600"
                            onClick={(e) => { e.stopPropagation(); deleteCampaign(campaign.id, campaign.projectId) }}
                          >
                            <Trash className="size-4 stroke-red-500" />
                            <span className="text-xs">Delete</span>
                          </button>
                        </div>
                        <div className="flex justify-center gap-4 items-center">
                          {campaignIsPast && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="w-fit text-xs gap-1.5"
                              aria-label="Duplicate as new campaign plan"
                              onClick={(e) => {
                                e.stopPropagation();
                                prefillPlanFormFromCampaign(campaign);
                                closeCampaignStartDateSettings(campaign.id);
                              }}
                            >
                              <CopyIcon className="h-4 w-4" />
                              Duplicate
                            </Button>
                          )}
                          <div onClick={(e) => e.stopPropagation()} className="z-50">
                            <DatePicker
                              onChange={(date) => {
                                if (date) {
                                  updateCampaignData.mutate({ id: campaign.id, startDate: date })
                                  closeCalendar(campaign.id);
                                  closeCampaignStartDateSettings(campaign.id);
                                }
                              }}
                              open={isCalenderOpen.includes(campaign.id)}
                              onFocus={() => openCalendar(campaign.id)}
                              onClickOutside={() => closeCalendar(campaign.id)}
                              showPopperArrow={true}
                              className="text-xs"
                              customInput={
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="w-fit text-xs gap-1.5"
                                  aria-label="Change campaign start date"
                                >
                                  <Calendar className="h-4 w-4" />
                                  Change Date
                                </Button>
                              }
                              disabled={updateCampaignData.isPending}
                            />
                          </div>
                          {campaign.goal !== "Blog News" && !isSourceSpecificGoal(campaign.goal) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5"
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  const selectedCampaignPlanner = campaignPlanner.find(goal => goal.goal.toLowerCase() === campaign.goal.toLowerCase());
                                  if (!selectedCampaignPlanner) {
                                    toast.error("Failed to find plan");
                                    return;
                                  }
                                  const intensityPlans = selectedCampaignPlanner.intensityPlans.find(p => p.targetAudience.toLowerCase() === campaign.targetAudience.toLowerCase());
                                  if (!intensityPlans) {
                                    toast.error("Failed to find plan");
                                    return;
                                  }
                                  const requiredCoins = intensityPlans.data.length * campaign.platforms.length;
                                  const userCoins = session?.user?.remainingChatGenerations || 0;
                                  
                                  if (userCoins < requiredCoins) {
                                    toast.error(`You need ${requiredCoins} coins to regenerate all content. You have ${userCoins} coins.`);
                                    return;
                                  }
                                  
                                  const yes = await confirm({
                                    title: "Regenerate all contents for this campaign?",
                                    description: `Regenerating content will use your ${requiredCoins} coins`
                                  });
                                  if (!yes) return;

                                  const plan = { ...intensityPlans, goal: selectedCampaignPlanner.goal };

                                  const d = await campaignPlannerMutation.mutateAsync({
                                    id: campaign.id,
                                    projectId: projectId as string,
                                    campaignName: campaign.name || "",
                                    plan,
                                    platforms: campaign.platforms
                                  });

                                  for (const chat of (d?.data?.chats || [])) {
                                    if (chat.status === "PENDING") {
                                      await generateChat(projectId as string, campaign.id, chat.day, chat.title);
                                      await sleep(2000);
                                      campaignPlannerData.refetch();
                                    }
                                  }
                                } catch { }
                              }}
                            >
                              <Sparkles className="h-4 w-4" />
                              Regenerate All
                            </Button>
                          )}
                        </div>
                        {!isSourceSpecificGoal(campaign.goal) && <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center justify-center gap-2 border rounded-md px-3 py-1.5"
                        >
                          <Switch
                            checked={campaign.repeatNextMonth || false}
                            onCheckedChange={async (checked) => {
                              if (checked) {
                                setPendingRepeatConfirmId(campaign.id);
                                return;
                              }
                              updateCampaignData.mutate({ id: campaign.id, repeatNextMonth: false });
                            }}
                            disabled={updateCampaignData.isPending}
                          />
                          <Label className="text-xs cursor-pointer">Repeat next month</Label>
                        </div>}
                        {(campaign.autoPostEnabled || hasScheduledPosts) && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center justify-center gap-2 border rounded-md px-3 py-1.5"
                          >
                            <Switch
                              checked={campaign.autoPostEnabled || hasScheduledPosts || false}
                              onCheckedChange={async (checked) => {
                                if (checked) {
                                  if (!selectedPlatformsForAutoPost[campaign.id]) {
                                    setSelectedPlatformsForAutoPost({
                                      ...selectedPlatformsForAutoPost,
                                      [campaign.id]: campaign.autoPostPlatforms && campaign.autoPostPlatforms.length > 0
                                        ? campaign.autoPostPlatforms
                                        : campaign.platforms,
                                    });
                                  }
                                  setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true });
                                } else {
                                  await updateCampaignData.mutateAsync({ id: campaign.id, autoPostEnabled: false });
                                }
                              }}
                            />
                            <Label className="text-xs cursor-pointer">Auto-post</Label>
                            {campaign.autoPostEnabled && campaign.autoPostTime && (() => {
                              const tz = (campaign.blogNewsMetadata as any)?.timezone || campaignTimezones[campaign.id] || "America/New_York";
                              const tzAbbr = (() => {
                                try { return new Date().toLocaleString("en-US", { timeZoneName: "short", timeZone: tz }).split(" ").pop() || tz; }
                                catch { return tz; }
                              })();
                              return (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-auto p-1 text-xs"
                                  onClick={() => setIsPlatformSelectorOpen({ ...isPlatformSelectorOpen, [campaign.id]: true })}
                                >
                                  <Clock className="h-3 w-3 mr-1" />
                                  {campaign.autoPostTime} {tzAbbr}
                                </Button>
                              );
                            })()}
                          </div>
                        )}
                      </DialogContent>
                    </Dialog>
                    {/* Repeat-next-month confirmation dialog */}
                    <Dialog
                      open={pendingRepeatConfirmId === campaign.id}
                      onOpenChange={(open) => { if (!open) setPendingRepeatConfirmId(null); }}
                    >
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Repeat this campaign next month?</DialogTitle>
                          <DialogDescription>
                            On the last day of this campaign, a new campaign named <strong>&ldquo;{campaign.name || "Campaign"} {new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" })}&rdquo;</strong> will be created automatically with the same settings.
                          </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                          <Button variant="outline" onClick={() => setPendingRepeatConfirmId(null)}>Cancel</Button>
                          <Button onClick={() => {
                            updateCampaignData.mutate({ id: campaign.id, repeatNextMonth: true });
                            setPendingRepeatConfirmId(null);
                          }}>
                            Yes, repeat it
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                );
                  })}
                  {/* Show/Hide old campaigns button at bottom center */}
                  {(() => {
                    // Check if old campaigns exist from metadata or loaded data
                    const hasOldCampaignsFromMetadata = (campaignPlannerData.data as any)?.hasOldCampaigns ?? false;
                    const oldCampaignsCount = oldCampaignsData.data?.chatsGroupedByCampaign?.length || 0;
                    const hasOldCampaignsFromData = oldCampaignsCount > 0;
                    
                    // Only show button when old campaigns actually exist
                    // Check metadata first (from getCampaignPlannerMetadata), then loaded data
                    const hasOldCampaigns = hasOldCampaignsFromMetadata || hasOldCampaignsFromData;
                    
                    // Debug logging (remove in production if needed)
                    if (process.env.NODE_ENV === 'development') {
                      console.log('[CampaignPlanner] Show older campaigns button check:', {
                        hasOldCampaignsFromMetadata,
                        hasOldCampaignsFromData,
                        hasOldCampaigns,
                        showOldCampaigns,
                        oldCampaignsCount,
                        campaignPlannerDataExists: !!campaignPlannerData.data,
                        campaignPlannerDataHasOldCampaigns: (campaignPlannerData.data as any)?.hasOldCampaigns,
                      });
                    }
                    
                    // Only show button when:
                    // 1. Older campaigns are currently shown (so user can hide them), OR
                    // 2. Old campaigns exist (confirmed from metadata or loaded data)
                    // Do NOT show by default - only show when old campaigns are confirmed to exist
                    if (showOldCampaigns || hasOldCampaigns) {
                      return (
                        <div className="flex justify-center mt-6">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowOldCampaigns(!showOldCampaigns)}
                            className="text-xs text-muted-foreground"
                            disabled={showOldCampaigns && oldCampaignsData.isLoading}
                          >
                            {showOldCampaigns && oldCampaignsData.isLoading ? (
                              <>
                                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                Loading...
                              </>
                            ) : showOldCampaigns ? (
                              "Hide older campaigns"
                            ) : (
                              "Show older campaigns"
                            )}
                          </Button>
                        </div>
                      );
                    }
                    return null;
                  })()}
                </>
              );
            })()}
          </>
        )
        }
      </div>

      {scheduleSuccess && (
        <ScheduleSuccessModal
          open={!!scheduleSuccess}
          onClose={() => setScheduleSuccess(null)}
          data={scheduleSuccess}
        />
      )}
    </div>
  );
}