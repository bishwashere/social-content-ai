const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
function load(file,dependencies={}){
 const filename=path.resolve(file),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const req=mod.require.bind(mod);mod.require=name=>name in dependencies?dependencies[name]:req(name);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return mod.exports;
}
const sources=load("src/lib/campaign-sources.ts");
const feed=load("src/lib/connected-job-source.ts",{"server-only":{}});
const now=new Date("2026-12-27T12:00:00Z");
const id=(n)=>n.toString(16).padStart(24,"0");
const job=(n,overrides={})=>({id:id(n),title:"Engineer "+n,company:"Example Company",location:"United States (Remote)",eligibility:{source:"employer-posting",scope:"country",countryCode:"US",verifiedAt:"2026-12-26T15:00:00Z"},postedAt:"2026-12-26",createdAt:"2026-12-26T14:00:00Z",...overrides});
const custom=sources.customTopicsPlan("Git\nDebugging\n\nHTTP");
assert.equal(custom.goal,"Custom Topics");assert.deepEqual(custom.data,[{day:1,task:"Git"},{day:2,task:"Debugging"},{day:3,task:"HTTP"}]);
assert.throws(()=>sources.customTopicsPlan("Git\ngit"));
assert.throws(()=>sources.customTopicsPlan(""));assert.throws(()=>sources.customTopicsPlan(Array.from({length:31},(_,i)=>"Topic"+i).join("\n")));
assert.throws(()=>sources.normalizeSourcePlan({...custom,data:[{day:2,task:"Git"}]},["facebook"]));
assert.throws(()=>sources.normalizeSourcePlan({...custom,data:[{day:1,task:"foo\nbar"}]},["facebook"]));
assert.equal(sources.normalizeSourcePlan(sources.connectedDataPlan(14),["facebook","linkedin"]).data.length,14);
assert.throws(()=>sources.normalizeSourcePlan(sources.connectedDataPlan(14),["instagram"]));
assert.match(sources.customTopicPrompt("Git"),/Today's topic: Git/);
assert.match(sources.customTopicPrompt("Git"),/not a product advertisement/);
assert.equal(sources.CAMPAIGN_SOURCE_GROUPS[0].goalIds.join(","),"1,2,3");
assert.deepEqual(sources.CAMPAIGN_SOURCE_GROUPS.map(g=>g.label),["Marketing & Engagement","Blog & News","Connected Data","Custom Topics"]);
const good=feed.eligibleConnectedJobs({jobs:[
  job(1),job(2,{location:"Canada",eligibility:{source:"employer-posting",scope:"country",countryCode:"CA",verifiedAt:"2026-12-26T15:00:00Z"}}),job(3,{postedAt:"2026-12-22"}),job(4,{createdAt:"2026-12-22T00:00:00Z"}),
  job(5,{location:"Remote only"}),job(6,{location:"Unknown"}),job(7,{location:""}),job(8,{postedAt:"2026-12-28"}),
  job(9,{postedAt:"2026-02-30"}),job(10,{location:"\u202EUnited States"}),job(1),
]},now);
const workdayUrl="https://testtenant.wd1.myworkdayjobs.com/Careers/job/Chicago/Example-Engineer_R123-1";
const restricted=job(19,{location:"United States (listed locations only)",eligibility:{source:"employer-posting",scope:"country",countryCode:"US",restriction:"listed-locations",employerUrl:workdayUrl,verifiedAt:"2026-12-26T15:00:00Z"}});
assert.equal(feed.eligibleConnectedJobs({jobs:[restricted]},now).length,1);
for(const platform of ["facebook","linkedin"]){
 const preview=feed.renderConnectedJob(restricted,platform,now);
 assert.match(preview,/United States \(listed locations only\)/);
 assert(preview.includes("Employer posting: "+workdayUrl));
 console.log("WORKDAY SYNTHETIC PREVIEW",platform,preview);
}
for(const bad of [{location:"Worldwide"},{location:"United States (Remote)"},{eligibility:{...restricted.eligibility,employerUrl:"https://bad.test/"}},{eligibility:{...restricted.eligibility,employerUrl:workdayUrl+"?tracking=1"}}]){
 assert.deepEqual(feed.eligibleConnectedJobs({jobs:[{...restricted,...bad}]},now),[]);
}
const worldwide=job(20,{location:"Worldwide",eligibility:{source:"employer-posting",scope:"worldwide",verifiedAt:"2026-12-26T15:00:00Z"}});
assert.equal(feed.eligibleConnectedJobs({jobs:[worldwide]},now).length,1);
for(const invalid of [
 {eligibility:undefined},{eligibility:{source:"aggregator",scope:"worldwide",verifiedAt:"2026-12-26T15:00:00Z"}},
 {location:"Worldwide"},{location:"Canada"},{eligibility:{...job(1).eligibility,verifiedAt:"2026-12-20T00:00:00Z"}},
 {eligibility:{...job(1).eligibility,verifiedAt:"2026-12-28T00:00:00Z"}},
]){
 const item=job(21,invalid);
 assert.deepEqual(feed.eligibleConnectedJobs({jobs:[item]},now),[]);
 assert.throws(()=>feed.renderConnectedJob(item,"facebook",now),/Unverified geographic eligibility/);
}
for(const platform of ["facebook","linkedin"]){
 console.log("SYNTHETIC PREVIEW",platform,feed.renderConnectedJob(worldwide,platform,now));
 console.log("SYNTHETIC PREVIEW",platform,feed.renderConnectedJob(good[0],platform,now));
}
assert.equal(good.length,2);assert.equal(good[0].location,"United States (Remote)");
assert.match(feed.renderConnectedJob(good[0],"facebook",now),/Location listed: United States \(Remote\)/);
assert.match(feed.renderConnectedJob(good[0],"linkedin",now),/eligibility/);
assert(!feed.renderConnectedJob(good[0],"facebook",now).includes("Worldwide"));
assert.match(feed.renderConnectedJob(good[0],"facebook",now),/https:\/\/www\.remoteworkfromanywhere\.com\/jobs\//);
assert.throws(()=>feed.renderConnectedJob(good[0],"instagram",now));
assert.throws(()=>feed.eligibleConnectedJobs({jobs:new Array(61).fill(job(1))},now));
assert.deepEqual(feed.eligibleConnectedJobs({jobs:[]},now),[]);
const oldFetch=global.fetch;
(async()=>{
 let requested;
 global.fetch=async(url,args)=>{requested={url,args};return Response.json({jobs:[job(1)]});};
 assert.equal((await feed.fetchConnectedJobs(now)).length,1);
 assert.equal(requested.url,"https://www.remoteworkfromanywhere.com/api/public/recent-jobs");
 assert.equal(requested.args.redirect,"error");
 global.fetch=async()=>new Response("offline",{status:503});
 await assert.rejects(()=>feed.fetchConnectedJobs(now));
 global.fetch=async()=>Response.json({jobs:[job(1,{location:"Worldwide",eligibility:undefined})]});
 assert.deepEqual(await feed.fetchConnectedJobs(now),[]);
 global.fetch=async()=>Response.json({jobs:[job(1,{postedAt:"2026-12-01"})]});
 assert.deepEqual(await feed.fetchConnectedJobs(now),[]);
 let caught=false;
 global.fetch=async(_url,args)=>{args.signal.addEventListener("abort",()=>caught=true);return new Promise(()=>{});};
 const before=Date.now();
 await assert.rejects(()=>feed.fetchConnectedJobs(now));
 assert(caught&&Date.now()-before<5000);
 console.log("PASS: source grouping, daily topics validation, fixed-origin job feed, actual location, freshness, no fabricated jobs, bounded timeout.");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{global.fetch=oldFetch;});
