import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import axios from "axios";
import type { User } from "@prisma/client";

/** Same referral and welcome automations for every successfully verified new account. */
export async function handleNewUserSignup(user: Pick<User, "id" | "email" | "name">) {
  try {
    const referralUsername = cookies().get("referral_username")?.value;
    if (referralUsername) {
      const partner = await prisma.referralPartner.findUnique({ where: { username: referralUsername } });
      if (partner) {
        await prisma.referralSignup.upsert({
          where: { userId: user.id },
          create: { referralPartnerId: partner.id, userId: user.id },
          update: {},
        });
      }
    }
  } catch { console.error("Unable to track signup referral"); }

  await Promise.all([
    process.env.TRAXN_WORKFLOW_SIGNUP_INBOUND_WEBHOOK_URL,
    process.env.TRAXN_WORKFLOW_ABANDON_INBOUND_WEBHOOK_URL,
  ].filter(Boolean).map(async url => {
    try {
      await axios.post(url!, { email: user.email, name: user.name }, { timeout: 5000 });
    } catch { console.error("Unable to dispatch new-user welcome workflow"); }
  }));
}
