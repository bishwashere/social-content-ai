import { prisma } from "@/lib/prisma";
import { digest } from "@/lib/email-auth-security";
import type { NextRequest } from "next/server";

export function requestAddress(req: NextRequest) {
  // Behind a trusted reverse proxy, the appended rightmost address is authoritative.
  return req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function allowAuthAttempt(scope: string, key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const id = digest(`${scope}:${key}:${bucket}`);
  // Mongo _id uniqueness protects against simultaneous bucket creation.
  let counter;
  try {
    counter = await prisma.authRateLimit.upsert({
      where: { id },
      create: { id, count: 1, expiresAt: new Date((bucket + 2) * windowMs) },
      update: { count: { increment: 1 } },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    counter = await prisma.authRateLimit.update({ where: { id }, data: { count: { increment: 1 } } });
  }
  // These are short-lived counters, never account records.
  if (Math.random() < 0.02) {
    await prisma.authRateLimit.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }).catch(() => {});
  }
  return counter.count <= limit;
}
