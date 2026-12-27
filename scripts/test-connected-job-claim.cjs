const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
function load(file,dependencies={}){
 const filename=path.resolve(file),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const req=mod.require.bind(mod);mod.require=name=>name in dependencies?dependencies[name]:req(name);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return mod.exports;
}
const sources=load("src/lib/campaign-sources.ts");
const feed=load("src/lib/connected-job-source.ts",{"server-only":{}});
const now=new Date("2026-12-27T12:00:00Z"),date=new Date(now.getTime()-3600000);
const campaignId="a".repeat(24);
const meta=(day)=>({source:sources.REMOTE_JOBS_SOURCE,campaignId,day});
const post=(id,day,platform)=>({id,projectId:"project",platform,date,oauthProviderId:platform,meta:meta(day),status:"pending"});
let state={rows:[post("fb1",1,"facebook"),post("li1",1,"linkedin"),post("fb2",2,"facebook"),post("li2",2,"linkedin")],campaign:{id:campaignId,projectId:"project",goal:sources.CONNECTED_DATA_GOAL,autoPostEnabled:true,platforms:["facebook","linkedin"],autoPostPlatforms:["facebook","linkedin"],chats:[{id:"c1",day:1,referencePostContent:null},{id:"c2",day:2,referencePostContent:null}]},disconnected:false};
const prisma={$transaction:async(fn)=>{
  const next=structuredClone(state);
  const tx={
    scheduledPost:{
      findFirst:async({where})=>next.rows.find(r=>r.id===where.id&&r.projectId===where.projectId&&r.status===where.status&&r.oauthProviderId===where.oauthProviderId&&r.platform===where.platform&&r.date<=where.date.lte),
      findMany:async({where})=>next.rows.filter(r=>r.projectId===where.projectId&&where.status.in.includes(r.status)&&r.date>=where.date.gte),
      updateMany:async({where,data})=>{const r=next.rows.find(r=>r.id===where.id&&r.status===where.status);if(!r)return {count:0};Object.assign(r,data);return {count:1};},
    },
    campaignPlanner:{findFirst:async({where})=>next.campaign&&where.id===next.campaign.id&&where.projectId===next.campaign.projectId&&where.goal===next.campaign.goal&&where.autoPostEnabled===next.campaign.autoPostEnabled?next.campaign:null},
    projectToOAuthProvider:{findFirst:async()=>next.disconnected?null:{id:"mapped"}},
    campaignChat:{update:async({where,data})=>{const chat=next.campaign.chats.find(c=>c.id===where.id);Object.assign(chat,data);return chat;}}
  };
  const result=await fn(tx);state=next;return result;
}};
const claim=load("src/lib/connected-job-campaign.ts",{"server-only":{},"@/lib/prisma":{prisma},"@/lib/campaign-sources":sources,"@/lib/connected-job-source":feed});
const job=(n)=>({id:String(n).padStart(24,"0"),title:"Job "+n,company:"Real Source",location:"Canada",eligibility:{source:"employer-posting",scope:"country",countryCode:"CA",verifiedAt:"2026-12-26T10:30:00Z"},postedAt:"2026-12-26",createdAt:"2026-12-26T10:00:00Z"});
(async()=>{
 const a=await claim.claimConnectedJobPost(state.rows[0],[job(1),job(2)],now);
 assert(a.ok);assert.equal(a.meta.sourceJobId,job(1).id);
 assert.equal(state.rows[0].status,"processing");
 const duplicate=await claim.claimConnectedJobPost(state.rows[0],[job(1),job(2)],now);
 assert.equal(duplicate.ok,false);assert.match(duplicate.reason,/Already claimed/);
 // Reordered feed still uses same real job for LinkedIn.
 const b=await claim.claimConnectedJobPost(state.rows[1],[job(2),job(1)],now);
 assert(b.ok);assert.equal(b.meta.sourceJobId,job(1).id);
 // Day two excludes day one's listing.
 const c=await claim.claimConnectedJobPost(state.rows[2],[job(1),job(2)],now);
 assert(c.ok);assert.equal(c.meta.sourceJobId,job(2).id);
 // Already selected second-day job has disappeared; do not replace after partial send.
 const d=await claim.claimConnectedJobPost(state.rows[3],[job(1)],now);
 assert.equal(d.ok,false);assert.match(d.reason,/no longer/);
 assert.equal(state.rows[3].status,"pending");
 state.disconnected=true;
 const e=await claim.claimConnectedJobPost(state.rows[3],[job(2)],now);
 assert.equal(e.ok,false);assert.match(e.reason,/disconnected/);
 state.disconnected=false;
 state.campaign.autoPostEnabled=false;
 const f=await claim.claimConnectedJobPost(state.rows[3],[job(2)],now);
 assert.equal(f.ok,false);assert.match(f.reason,/inactive/);
 const cron=fs.readFileSync("src/app/api/post/route.ts","utf8");
 assert(cron.indexOf('meta?.source === REMOTE_JOBS_SOURCE')<cron.indexOf('if (post.content || !meta?.campaignId'));
 assert.match(cron,/freshJobs \|\|= fetchConnectedJobs/);
 console.log("PASS: connected source claims are atomic, repeat-safe, same job across platforms, distinct day records, no stale fallback, inactive and disconnected destination checks.");
})().catch(e=>{console.error(e);process.exitCode=1});
