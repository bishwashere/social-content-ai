"use client";
import { useContinueWithGoogle, useSession } from "@/backend-apis/auth/hooks";
import React, { useState } from "react";
import { useGoogleLogin } from "@react-oauth/google";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useRouter } from "next/navigation";
import { MoveRight, Lock, Shield, Check } from "lucide-react";
import { EmailLogin } from "./email-login";
import { EmailSignup } from "./email-signup";
import Link from "next/link";
import { markEverAuthenticated } from "@/lib/returning-visitor";

type Props = {
  triggerClassName?: string;
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  gotoDashboard?: React.ReactNode;
  buttonText?: string;
  /** If true, will show pricing modal after login */
  showPricingAfterLogin?: boolean;
  /** Preferred billing period to pre-select in pricing modal */
  billingPeriod?: "monthly" | "yearly";
};

// Storage key for premium intent
export const PREMIUM_INTENT_KEY = "nextpostai_premium_intent";

const GoogleLoginButton = ({
  triggerClassName,
  externalOpen,
  onExternalOpenChange,
  trigger,
  gotoDashboard,
  buttonText = "Start with 100 free credits",
  showPricingAfterLogin = false,
  billingPeriod,
}: Props) => {
  const [open, setOpen] = useState(false);
  const continueWithGoogle = useContinueWithGoogle();
  const router = useRouter();
  const { isLoading, isError } = useSession();
  
  // Store premium intent before login
  const storePremiumIntent = () => {
    if (showPricingAfterLogin) {
      localStorage.setItem(PREMIUM_INTENT_KEY, JSON.stringify({
        showPricing: true,
        billingPeriod: billingPeriod || "yearly",
        timestamp: Date.now(),
      }));
    }
  };

  const login = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      try {
        const res = await continueWithGoogle.mutateAsync({
          credential: tokenResponse.access_token,
        });

        if (res?.data?.bearerToken) {
          localStorage.setItem("nextpostai_token", res.data.bearerToken);
        }
        markEverAuthenticated();

        router.replace("/dashboard");
      } catch {}
    },
    scope: "profile email",
  });

  const [tab, setTab] = useState<"google" | "email" | "signup">("google");

  // Always show the trigger button, but conditionally show login dialog or dashboard button
  // This ensures the button is always visible, preventing hydration issues
  const isAuthenticated = !isLoading && !isError;
  
  return (
    <Dialog
      open={externalOpen ?? open}
      onOpenChange={(val) => {
        setOpen(val);
        onExternalOpenChange?.(val);
        if (val) {
          // Store premium intent when dialog opens
          storePremiumIntent();
        } else {
          setTab("google");
        }
      }}
    >
      {isAuthenticated ? (
        gotoDashboard ?? (
          <Button
            className={triggerClassName}
            onClick={() => router.push("/dashboard")}
          >
            {buttonText}
            <MoveRight className="scale-125" />
          </Button>
        )
      ) : (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button className={triggerClassName}>
              {buttonText}
              <MoveRight className="scale-125" />
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-auto" data-auth-dialog="true">
        <DialogClose />

        {tab === "email" ? (
          <EmailLogin onBackClick={() => setTab("google")} />
        ) : tab === "signup" ? (
          <EmailSignup onBackClick={() => setTab("google")} />
        ) : (
          <>
            <DialogHeader>
              <DialogDescription className="text-center">
                Sign in or create a free account
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col items-center py-4 gap-2">
              <Button
                loading={continueWithGoogle.isPending}
                className="w-full max-w-sm flex items-center justify-center gap-2 py-6"
                onClick={() => login()}
              >
                <img
                  src="https://www.svgrepo.com/show/475656/google-color.svg"
                  alt=""
                  className="size-5"
                />
                Continue with Google
              </Button>
              <Button
                loading={continueWithGoogle.isPending}
                variant="secondary"
                className="w-full max-w-sm flex items-center justify-center gap-2 py-6"
                onClick={() => setTab("email")}
              >
                Login with Email
              </Button>
              <Button variant="outline" className="w-full max-w-sm py-6" onClick={() => setTab("signup")}>
                Sign up with Email
              </Button>

              <div className="mt-6 flex flex-col gap-3">
                <div className="flex items-center justify-center gap-6 text-xs text-muted-foreground flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Encrypted Connection</span>
                  </div>
                  <Link 
                    href="/privacy" 
                    className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Privacy Protected</span>
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    <span>No credit card required</span>
                  </div>
                  <Link 
                    href="/terms" 
                    className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Terms</span>
                  </Link>
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default GoogleLoginButton;
