import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const PREFIX = "scrypt-v1";
export const SIGNUP_EXPIRY_MS = 15 * 60 * 1000;
export const SIGNUP_RESEND_MS = 60 * 1000;
export const SIGNUP_MAX_ATTEMPTS = 5;
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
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
