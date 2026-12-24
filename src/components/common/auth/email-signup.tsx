"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import api from "@/backend-apis/axios";
import Cookies from "js-cookie";
import { AUTH_TOKEN_COOKIE_NAME } from "@/constants/common";
import { markEverAuthenticated } from "@/lib/returning-visitor";
import { LOW_CREDIT_SESSION_KEY } from "@/lib/low-credit-pricing";
import Link from "next/link";

function message(error: unknown) {
  const e = error as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || "Something went wrong. Please try again.";
}

export function EmailSignup({ onBackClick }: { onBackClick: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"details" | "verify">("details");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const router = useRouter();
  const queryClient = useQueryClient();

  async function requestCode(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.post("/auth/email-signup/start", { name, email, password, acceptedTerms });
      setStep("verify");
      setCode("");
      setNotice("If this email can be registered, your code is on its way. Already have an account? Sign in instead.");
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/auth/email-signup/verify", { email, code });
      const data = response.data.data;
      if (!data?.bearerToken) throw new Error("Missing sign-in session");
      Cookies.set(AUTH_TOKEN_COOKIE_NAME, data.bearerToken, { expires: 30, secure: process.env.NODE_ENV === "production", sameSite: "lax" });
      localStorage.setItem("nextpostai_token", data.bearerToken);
      sessionStorage.removeItem(LOW_CREDIT_SESSION_KEY);
      queryClient.setQueryData(["session"], data);
      markEverAuthenticated();
      setPassword("");
      router.replace("/dashboard");
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  return <>
    <DialogHeader>
      <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => {
        setError(""); setNotice("");
        if (step === "verify") setStep("details"); else onBackClick();
      }} disabled={busy}><ArrowLeft /> Back</Button>
      <DialogTitle>{step === "details" ? "Create an account" : "Verify your email"}</DialogTitle>
      <DialogDescription>{step === "details" ? "Start free with 100 posts. No credit card required." : `Enter the 8-digit code sent to ${email}.`}</DialogDescription>
    </DialogHeader>
    {step === "details" ? (
      <form onSubmit={requestCode} className="space-y-3">
        <div className="space-y-1"><Label htmlFor="signup-name">Name</Label><Input id="signup-name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} maxLength={100} required /></div>
        <div className="space-y-1"><Label htmlFor="signup-email">Email</Label><Input id="signup-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} required /></div>
        <div className="space-y-1"><Label htmlFor="signup-password">Password</Label><Input id="signup-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} minLength={12} maxLength={128} required /><p className="text-xs text-muted-foreground">At least 12 characters.</p></div>
        <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={acceptedTerms} onChange={e => setAcceptedTerms(e.target.checked)} required className="mt-1" /><span>I agree to the <Link href="/terms" target="_blank" className="underline">Terms</Link> and have read the <Link href="/privacy" target="_blank" className="underline">Privacy Policy</Link>.</span></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" loading={busy}>Send verification code</Button>
      </form>
    ) : (
      <form onSubmit={verify} className="space-y-3">
        <div className="space-y-1"><Label htmlFor="signup-code">Verification code</Label><Input id="signup-code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} pattern="[0-9]{8}" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} required /></div>
        <p className="text-xs text-muted-foreground">{notice} The code expires in 15 minutes.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 8}>Verify and create account</Button>
        <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => requestCode()}>Resend code</Button>
      </form>
    )}
  </>;
}
