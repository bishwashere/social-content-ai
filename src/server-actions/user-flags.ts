"use server";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { AUTH_TOKEN_COOKIE_NAME } from "@/constants/common";
import { verifyJWT } from "@/lib/jwt";

export async function markFreeCreditsCongratsShown(userId: string) {
  const token = cookies().get(AUTH_TOKEN_COOKIE_NAME)?.value;
  const payload = token && verifyJWT(token, process.env.JWT_SECRET as string);
  if (!payload || payload.id !== userId) throw new Error("Unauthorized");
  return prisma.user.update({
    where: { id: userId },
    data: { freeCreditsCongratsShown: true },
    select: { id: true, freeCreditsCongratsShown: true },
  });
}

export async function markDemoCampaignCreated(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { demoCampaignCreated: true },
  });
}
