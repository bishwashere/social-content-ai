import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateJWT } from "@/lib/jwt";
import { sendNextResponse } from "@/lib/send-next-response";
import { allowAuthAttempt, requestAddress } from "@/lib/email-auth-rate-limit";
import { digest, equalString, normalizeEmail, safeUser, SIGNUP_MAX_ATTEMPTS, verificationDigest } from "@/lib/email-auth-security";
import { handleNewUserSignup } from "@/lib/new-user-signup";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().trim().max(254).email(), code: z.string().regex(/^\d{8}$/) });
const invalid = () => sendNextResponse({ status: 400, message: "Invalid or expired verification code. Request a new code if needed." });

export async function POST(req: NextRequest) {
  try {
    const input = schema.safeParse(await req.json());
    if (!input.success) return invalid();
    const email = normalizeEmail(input.data.email);
    if (!await allowAuthAttempt("signup-verify-ip", requestAddress(req), 50, 60 * 60 * 1000) ||
        !await allowAuthAttempt("signup-verify-email", email, 20, 60 * 60 * 1000)) {
      return sendNextResponse({ status: 429, message: "Too many attempts. Please try again later." });
    }
    const id = digest(email);
    const now = new Date();
    const challenge = await prisma.emailSignupChallenge.findUnique({ where: { id } });
    if (!challenge || challenge.expiresAt <= now || challenge.attempts >= SIGNUP_MAX_ATTEMPTS) return invalid();
    const condition = { id, codeHash: challenge.codeHash, expiresAt: { gt: now }, attempts: { lt: SIGNUP_MAX_ATTEMPTS } };
    if (!equalString(challenge.codeHash, verificationDigest(email, input.data.code))) {
      await prisma.emailSignupChallenge.updateMany({ where: condition, data: { attempts: { increment: 1 } } });
      return invalid();
    }
    // Consume only the matching active challenge once, even with concurrent requests.
    const consumed = await prisma.emailSignupChallenge.deleteMany({ where: condition });
    if (consumed.count !== 1) return invalid();
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (existing) return sendNextResponse({ status: 409, message: "An account already exists. Sign in instead." });
    let user;
    try {
      user = await prisma.user.create({
        data: {
          email, name: challenge.name, password: challenge.passwordHash, avatarUrl: "",
          idFromProvider: "", createdAt: now, updatedAt: now,
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") return sendNextResponse({ status: 409, message: "Account already exists. Sign in instead." });
      throw e;
    }
    await handleNewUserSignup(user);
    const jwt = generateJWT({ id: user.id, email: user.email }, process.env.JWT_SECRET!);
    return sendNextResponse({ status: 200, message: `Welcome, ${user.name}`, data: { user: safeUser(user), bearerToken: jwt, subscription: [] } });
  } catch {
    console.error("Email signup verification failed");
    return sendNextResponse({ status: 500, message: "Unable to complete signup. Please try again." });
  }
}
