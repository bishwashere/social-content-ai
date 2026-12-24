import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { mail } from "@/lib/mail";
import { sendNextResponse } from "@/lib/send-next-response";
import { allowAuthAttempt, requestAddress } from "@/lib/email-auth-rate-limit";
import { digest, hashPassword, newVerificationCode, normalizeEmail, SIGNUP_EXPIRY_MS, SIGNUP_RESEND_MS, verificationDigest } from "@/lib/email-auth-security";

export const runtime = "nodejs";
const schema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).email(),
  password: z.string().min(12).max(128),
  acceptedTerms: z.literal(true),
});
const ok = () => sendNextResponse({ status: 200, message: "If this email can be registered, a verification code has been sent. Existing users should sign in." });

export async function POST(req: NextRequest) {
  try {
    const input = schema.safeParse(await req.json());
    if (!input.success) return sendNextResponse({ status: 422, message: "Enter your name, a valid email, a password of at least 12 characters and accept the terms." });
    const { name, password } = input.data;
    const email = normalizeEmail(input.data.email);
    const id = digest(email);
    if (!await allowAuthAttempt("signup-send-ip", requestAddress(req), 12, 60 * 60 * 1000) ||
        !await allowAuthAttempt("signup-send-email", email, 4, 60 * 60 * 1000)) {
      return sendNextResponse({ status: 429, message: "Too many attempts. Please try again later." });
    }

    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (existing) return ok();
    const now = new Date();
    const code = newVerificationCode();
    const data = {
      email, name, passwordHash: await hashPassword(password),
      codeHash: verificationDigest(email, code),
      expiresAt: new Date(now.getTime() + SIGNUP_EXPIRY_MS),
      resendAfter: new Date(now.getTime() + SIGNUP_RESEND_MS),
      attempts: 0,
    };
    // Update only after the resend interval. Concurrent requests cannot overwrite each other's code.
    const updated = await prisma.emailSignupChallenge.updateMany({ where: { id, resendAfter: { lte: now } }, data });
    if (!updated.count) {
      try { await prisma.emailSignupChallenge.create({ data: { id, ...data } }); }
      catch (e) {
        if ((e as { code?: string }).code === "P2002") return sendNextResponse({ status: 429, message: "Wait one minute before requesting a new code." });
        throw e;
      }
    }
    if (Math.random() < 0.02) await prisma.emailSignupChallenge.deleteMany({ where: { expiresAt: { lt: now } } }).catch(() => {});
    try {
      await mail.send({
        to: [email], subject: "Verify your NextPostAI email",
        html: `<p>Your NextPostAI verification code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:3px">${code}</p><p>It expires in 15 minutes. If you did not request this, you can ignore this message.</p>`,
      });
    } catch {
      // Permit an immediate retry when delivery failed, without retaining an unusable code.
      await prisma.emailSignupChallenge.deleteMany({ where: { id, codeHash: data.codeHash } });
      return sendNextResponse({ status: 503, message: "Unable to send a verification email right now. Please try again." });
    }
    return ok();
  } catch {
    console.error("Email signup start failed");
    return sendNextResponse({ status: 500, message: "Unable to begin signup. Please try again." });
  }
}
