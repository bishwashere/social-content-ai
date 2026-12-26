"use server";

import { runCampaignDayGeneration } from "@/lib/campaign-utils";
import { CUSTOM_TOPICS_GOAL, CONNECTED_DATA_GOAL } from "@/lib/campaign-sources";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { AUTH_TOKEN_COOKIE_NAME, INVITED_USER_ROLES } from "@/constants/common";
import { verifyJWT } from "@/lib/jwt";

export const generateCampaignChat = async (props: {
  projectId: string;
  id: string;
  prompt: string;
  userId: string;
  day: number;
  productRelated: boolean;
}) => {
  const campaign = await prisma.campaignPlanner.findFirst({
    where:{id:props.id,projectId:props.projectId},
    select:{goal:true},
  });
  if(campaign?.goal === CONNECTED_DATA_GOAL) {
    return {success:false as const,message:"Connected data is fetched at publishing time."};
  }
  if(campaign?.goal === CUSTOM_TOPICS_GOAL) {
    const token = (await cookies()).get(AUTH_TOKEN_COOKIE_NAME)?.value;
    const payload = token && verifyJWT(token, process.env.JWT_SECRET as string);
    const user = payload && await prisma.user.findUnique({where:{email:payload.email},select:{id:true}});
    if(!user || user.id !== props.userId) return {success:false as const,message:"Please sign in to generate this campaign."};
    const project=await prisma.projects.findFirst({where:{id:props.projectId,OR:[{userId:user.id},{invitedUsers:{some:{userId:user.id,role:INVITED_USER_ROLES.EDITOR}}}]},select:{id:true}});
    if(!project) return {success:false as const,message:"You do not have permission to edit this campaign."};
  }
  return runCampaignDayGeneration({
    projectId: props.projectId,
    campaignId: props.id,
    userId: props.userId,
    day: props.day,
    prompt: props.prompt,
    productRelated: props.productRelated,
  });
};
