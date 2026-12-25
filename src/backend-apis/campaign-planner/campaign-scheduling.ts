"use server";

import { cookies } from "next/headers";
import { AUTH_TOKEN_COOKIE_NAME } from "@/constants/common";
import { verifyJWT } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import { scheduleCampaign, type ScheduleArgs, type ScheduleResult } from "@/lib/campaign-scheduling-core";

// Only an authenticated editor/owner can schedule or debit credits. The
// browser's userId is not an authority; use the signed session instead.
async function scheduleForCurrentUser(args: ScheduleArgs, blog: boolean): Promise<ScheduleResult> {
  try {
    const token = (await cookies()).get(AUTH_TOKEN_COOKIE_NAME)?.value;
    const payload = token && verifyJWT(token, process.env.JWT_SECRET as string);
    const user = payload && await prisma.user.findUnique({
      where: { email: payload.email },
      select: { id: true },
    });
    if (!user) return { success: false, scheduledCount: 0, errors: ["Please sign in to schedule your campaign"] };
    return scheduleCampaign({ ...args, userId: user.id }, blog);
  } catch {
    return { success: false, scheduledCount: 0, errors: ["Unable to verify your session"] };
  }
}

export const scheduleCampaignPosts = async (args: ScheduleArgs): Promise<ScheduleResult> =>
  scheduleForCurrentUser(args, false);

export const scheduleCampaignTasks = async (args: ScheduleArgs): Promise<ScheduleResult> =>
  scheduleForCurrentUser(args, true);
