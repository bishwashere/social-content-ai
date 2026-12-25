import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { PrismaClient } from "@prisma/client";

const derive = promisify(scrypt);
const PREFIX = "scrypt-v1";
export const SIGNUP_EXPIRY_MS = 15 * 60 * 1000;
export const SIGNUP_RESEND_MS = 60 * 1000;
export const SIGNUP_MAX_ATTEMPTS = 5;
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
// MongoDB's Prisma case-insensitive equality can interpret + and other regex
// metacharacters in a valid email. New accounts are stored canonicalized, so
// use unique exact equality first. For legacy mixed-case accounts, use a
// literal anchored regex and verify the returned email before selecting it.
export function literalEmailPattern(email: string): string {
  return "^" + normalizeEmail(email).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
}
export async function findUserByEmail(db: Pick<PrismaClient, "user">, email: string) {
  const canonical = normalizeEmail(email);
  const exact = await db.user.findUnique({ where: { email: canonical } });
  if (exact) return exact;
  const raw = await db.user.findRaw({
    filter: { email: { $regex: literalEmailPattern(canonical), $options: "i" } },
    options: { projection: { email: 1, _id: 0 }, limit: 2 },
  });
  if (!Array.isArray(raw)) throw new Error("Unexpected email lookup result");
  const matches = raw.filter((record): record is { email: string } =>
    record !== null && typeof record === "object" && !Array.isArray(record)
      && typeof record.email === "string" && normalizeEmail(record.email) === canonical
  );
  if (matches.length > 1) throw new Error("Ambiguous legacy email");
  return matches.length === 1 ? db.user.findUnique({ where: { email: matches[0].email } }) : null;
}

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export function equalString(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(password, salt, 64)) as Buffer;
  return `${PREFIX}$${salt}$${key.toString("hex")}`;
}

export async function checkPassword(password: string, stored: string) {
  // Preserve sign-in for legacy users and migrate them after a successful login.
  if (!stored.startsWith(PREFIX + "$")) return equalString(password, stored);
  const parts = stored.split("$");
  if (parts.length !== 3 || !/^[a-f0-9]{32}$/.test(parts[1]) || !/^[a-f0-9]{128}$/.test(parts[2])) return false;
  const key = (await derive(password, parts[1], 64)) as Buffer;
  return timingSafeEqual(key, Buffer.from(parts[2], "hex"));
}

export const isHashedPassword = (stored: string) => stored.startsWith(PREFIX + "$");
export const newVerificationCode = () => randomInt(0, 100_000_000).toString().padStart(8, "0");
export function verificationDigest(email: string, code: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Authentication is not configured");
  return createHmac("sha256", secret).update(`email-signup-v1:${email}:${code}`).digest("hex");
}
export function safeUser<T extends { password?: string | null }>(user: T) {
  const { password: _password, ...publicUser } = user;
  return publicUser;
}
