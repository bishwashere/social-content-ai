"use client";

import { createContext, useContext, useEffect, useState } from "react";
import PricingModal from "@/components/common/pricing-modal";
import { CoinsModal } from "@/components/common/coins-modal";
import { useSession } from "@/backend-apis/auth/hooks";
import { useGetAllProjects } from "@/backend-apis/projects/hooks";
import { isSubscriptionExpired } from "@/lib/sub";
import { PREMIUM_INTENT_KEY } from "@/components/common/auth/google-login-button";
import { LOW_CREDIT_SESSION_KEY, shouldShowLowCreditPricing } from "@/lib/low-credit-pricing";

type PricingModalContextType = {
  open: boolean;
  setOpen: (open: boolean) => void;
  coinsModalOpen: boolean;
  setCoinsModalOpen: (open: boolean) => void;
  handleCoinsFinished: () => void;
};

const PricingModalContext = createContext<PricingModalContextType | undefined>(undefined);

export function PricingModalProvider({ children }: { children: React.ReactNode }) {
  const { data, isLoading } = useSession();
  const projects = useGetAllProjects();
  const [open, setOpenState] = useState(false);
  const [coinsModalOpen, setCoinsModalOpen] = useState(false);
  const [lowCreditBalance, setLowCreditBalance] = useState<number | undefined>();
  const [defaultBillingPeriod, setDefaultBillingPeriod] = useState<"monthly" | "yearly">("yearly");
  const subscription = data?.subscription;
  const active = Boolean(subscription?.endsAt && !isSubscriptionExpired(subscription.endsAt).isExpired);

  const setOpen = (next: boolean) => {
    setLowCreditBalance(undefined);
    setOpenState(next);
  };

  // Check just once per login/browser session, never when a balance decreases mid-session.
  // Explicit premium clicks still work at any balance.
  useEffect(() => {
    if (isLoading || !data?.user?.id || projects.isLoading || !projects.data) return;
    const userId = data.user.id;
    try {
      const intentStr = localStorage.getItem(PREMIUM_INTENT_KEY);
      if (intentStr) {
        localStorage.removeItem(PREMIUM_INTENT_KEY);
        const intent = JSON.parse(intentStr);
        if (!active && intent.showPricing && intent.timestamp && Date.now() - intent.timestamp < 5 * 60 * 1000) {
          setDefaultBillingPeriod(intent.billingPeriod === "monthly" ? "monthly" : "yearly");
          setLowCreditBalance(undefined);
          setOpenState(true);
          sessionStorage.setItem(LOW_CREDIT_SESSION_KEY, userId);
          return;
        }
      }
    } catch {
      localStorage.removeItem(PREMIUM_INTENT_KEY);
    }
    if (sessionStorage.getItem(LOW_CREDIT_SESSION_KEY) === userId) return;
    sessionStorage.setItem(LOW_CREDIT_SESSION_KEY, userId);
    const credits = data.user.remainingChatGenerations;
    if (shouldShowLowCreditPricing({ credits, hasActiveSubscription: active, projectCount: projects.data.length })) {
      setDefaultBillingPeriod("monthly");
      setLowCreditBalance(credits);
      setOpenState(true);
    }
  }, [data?.user?.id, data?.user?.remainingChatGenerations, active, isLoading, projects.isLoading, projects.data]);

  const handleCoinsFinished = () => {
    const hasNoTokens = (data?.user?.remainingChatGenerations ?? 0) <= 0;
    if ((hasNoTokens && !active) || subscription?.status === "trial" || subscription?.status === "trialing") {
      setOpen(true);
    } else {
      setCoinsModalOpen(true);
    }
  };

  return (
    <PricingModalContext.Provider value={{ open, setOpen, coinsModalOpen, setCoinsModalOpen, handleCoinsFinished }}>
      <PricingModal open={open} setOpen={setOpen} defaultBillingPeriod={defaultBillingPeriod} lowCreditBalance={lowCreditBalance} />
      <CoinsModal open={coinsModalOpen} setOpen={setCoinsModalOpen} />
      {children}
    </PricingModalContext.Provider>
  );
}

export function usePricingModal() {
  const context = useContext(PricingModalContext);
  if (!context) throw new Error("usePricingModal must be used within a PricingModalProvider");
  return context;
}
