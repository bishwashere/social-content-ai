import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { CONNECTED_DATA_GOAL, CONNECTED_DATA_PLATFORMS, REMOTE_JOBS_SOURCE } from "@/lib/campaign-sources";
import { type ConnectedJob, renderConnectedJob } from "@/lib/connected-job-source";

const SOURCE_MARKER = REMOTE_JOBS_SOURCE+":";
const ID = /^[a-f\d]{24}$/i;
const existingJob = (value: string|null|undefined) => value?.startsWith(SOURCE_MARKER) ? value.slice(SOURCE_MARKER.length) : "";
type QueuePost = {id:string;projectId:string;oauthProviderId:string|null;platform:string;date:Date;meta:unknown};
type Claim = {ok:true;content:string;meta:Prisma.InputJsonValue}|{ok:false;reason:string};
const isConflict=(e:unknown)=>e instanceof Prisma.PrismaClientKnownRequestError && ["P2034","P2002"].includes(e.code);

/** Reserve one source job per campaign/day and claim a platform's queued row
 * atomically. No future content is selected and no AI sees external listing text.
 * A processing row is not automatically resent following an uncertain send. */
export async function claimConnectedJobPost(post:QueuePost,jobs:ConnectedJob[],now:Date):Promise<Claim>{
  const meta=post.meta as {source?:unknown;campaignId?:unknown;day?:unknown}|null;
  if(!meta||meta.source!==REMOTE_JOBS_SOURCE||typeof meta.campaignId!=="string"||!ID.test(meta.campaignId)||
    typeof meta.day!=="number"||!Number.isInteger(meta.day)||meta.day<1||meta.day>30||
    !CONNECTED_DATA_PLATFORMS.includes(post.platform as any)||!post.oauthProviderId||post.date>now){
    return {ok:false,reason:"Invalid connected-data schedule"};
  }
  const campaignId=meta.campaignId,day=meta.day;
  for(let attempt=0;attempt<3;attempt++){
    try{
      return await prisma.$transaction(async tx=>{
        const row=await tx.scheduledPost.findFirst({where:{id:post.id,projectId:post.projectId,status:"pending",date:{lte:now},oauthProviderId:post.oauthProviderId,platform:post.platform},select:{id:true}});
        if(!row)return {ok:false,reason:"Already claimed or removed"} as const;
        const campaign=await tx.campaignPlanner.findFirst({
          where:{id:campaignId,projectId:post.projectId,goal:CONNECTED_DATA_GOAL,autoPostEnabled:true},
          select:{id:true,platforms:true,autoPostPlatforms:true,chats:{select:{id:true,day:true,referencePostContent:true}}}
        });
        if(!campaign||!campaign.autoPostPlatforms.includes(post.platform))return {ok:false,reason:"Connected-data campaign is inactive"} as const;
        const provider=await tx.projectToOAuthProvider.findFirst({where:{projectId:post.projectId,oauthProviderId:post.oauthProviderId!,oauthProvider:{platform:post.platform as "facebook"|"linkedin"}},select:{id:true}});
        if(!provider)return {ok:false,reason:"The selected social account is disconnected"} as const;
        const chat=campaign.chats.find(c=>c.day===day);
        if(!chat)return {ok:false,reason:"Connected-data day not found"} as const;
        const assignedId=existingJob(chat.referencePostContent);
        const used=new Set(campaign.chats.filter(c=>c.day!==day).map(c=>existingJob(c.referencePostContent)).filter(Boolean));
        if(!assignedId){
          // Also suppress recent job IDs in other campaigns from the same project.
          const recent=await tx.scheduledPost.findMany({
            where:{projectId:post.projectId,status:{in:["processing","success"]},date:{gte:new Date(now.getTime()-72*60*60*1000)}},
            select:{meta:true},
          });
          for(const other of recent){
            const m=other.meta as {source?:unknown;sourceJobId?:unknown;campaignId?:unknown;day?:unknown}|null;
            if(m?.source===REMOTE_JOBS_SOURCE&&typeof m.sourceJobId==="string"&&(m.campaignId!==campaignId||m.day!==day))used.add(m.sourceJobId);
          }
        }
        const job=assignedId?jobs.find(j=>j.id===assignedId):jobs.find(j=>!used.has(j.id));
        if(!job)return {ok:false,reason:assignedId?"Previously selected listing is no longer in the fresh public feed":"No fresh, unused remote job with a known listed location"} as const;
        const content=renderConnectedJob(job,post.platform,now);
        const nextMeta={...meta,sourceJobId:job.id} as Prisma.InputJsonValue;
        // Both destinations render the same job for this campaign-day. If a
        // second transaction competes for the chat it must retry with its ID.
        const contents=Object.fromEntries(campaign.platforms.filter(p=>CONNECTED_DATA_PLATFORMS.includes(p as any)).map(p=>[p,renderConnectedJob(job,p,now)]));
        await tx.campaignChat.update({where:{id:chat.id},data:{referencePostContent:SOURCE_MARKER+job.id,status:"GENERATED",contents}});
        const changed=await tx.scheduledPost.updateMany({where:{id:post.id,status:"pending"},data:{status:"processing",content,meta:nextMeta,error:null}});
        if(changed.count!==1)throw new Error("Connected post claim conflict");
        return {ok:true,content,meta:nextMeta} as const;
      },{maxWait:5000,timeout:10000});
    }catch(e){ if(isConflict(e)&&attempt<2)continue;break; }
  }
  return {ok:false,reason:"Unable to safely reserve the fresh listing"};
}
