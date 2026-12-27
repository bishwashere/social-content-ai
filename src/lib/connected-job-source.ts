import "server-only";

export const JOB_PORTAL_ORIGIN = "https://www.remoteworkfromanywhere.com";
const FEED = JOB_PORTAL_ORIGIN + "/api/public/recent-jobs";
const MAX_AGE_MS = 72 * 60 * 60 * 1000;
const MAX_FEED_BYTES = 128 * 1024;
const ID = /^[a-f\d]{24}$/i;
const UNSAFE_TEXT = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const NO_LOCATION = /^(?:remote(?:\s+(?:only|job|work))?|anywhere|unknown|unspecified|not\s+(?:available|specified|provided|listed)|n\/?a|none|null|tbd|hybrid|[-–—]+)$/i;
export type JobEligibility = {source:"employer-posting";scope:"country"|"worldwide";verifiedAt:string;countryCode?:string;restriction?:"listed-locations";employerUrl?:string};
export type ConnectedJob = {id:string;title:string;company:string;location:string;postedAt:string;createdAt:string;eligibility:JobEligibility};
const countryNames = new Intl.DisplayNames(["en"], {type:"region",fallback:"none"});

function text(value:unknown,max:number):string|null{
  if(typeof value !== "string")return null;
  const s=value.trim();
  return s.length>0&&s.length<=max&&!UNSAFE_TEXT.test(s)?s:null;
}
function dateMs(value:unknown):number{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))return NaN;
  if(value.includes("T")) {
    if(Number(value.slice(11,13))>23||Number(value.slice(14,16))>59||Number(value.slice(17,19))>59)return NaN;
    const offset=value.match(/[+-](\d{2}):(\d{2})$/);
    if(offset&&(Number(offset[1])>23||Number(offset[2])>59))return NaN;
  }
  const day=value.slice(0,10), parsed=Date.parse(day+"T00:00:00.000Z");
  if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==day)return NaN;
  return Date.parse(value);
}

// Old feed responses contain inferred location labels; do not trust them.
// Only an explicit, recent, internally-verified employer record may be used.
function verifiedEligibility(value:unknown,location:string,now:Date):JobEligibility|null{
  if(!value||typeof value!=="object")return null;
  const e=value as Record<string,unknown>;
  if(e.source!=="employer-posting"||typeof e.verifiedAt!=="string"||!e.verifiedAt.includes("T"))return null;
  const checked=dateMs(e.verifiedAt);
  if(!Number.isFinite(checked)||checked>now.getTime()||checked<now.getTime()-MAX_AGE_MS)return null;
  if(e.scope==="worldwide"&&location==="Worldwide"&&e.countryCode===undefined&&e.restriction===undefined&&e.employerUrl===undefined)return {source:"employer-posting",scope:"worldwide",verifiedAt:e.verifiedAt};
  if(e.scope!=="country"||typeof e.countryCode!=="string"||!/^[A-Z]{2}$/.test(e.countryCode))return null;
  const country=countryNames.of(e.countryCode);
  if(!country||country==="Unknown Region"||country===e.countryCode)return null;
  if(e.restriction==="listed-locations"){
    // Only canonical direct Workday public posting URLs may be presented.
    if(e.countryCode!=="US"||location!==country+" (listed locations only)"||typeof e.employerUrl!=="string")return null;
    try{
      const u=new URL(e.employerUrl);
      if(u.protocol!=="https:"||!/^([a-z0-9-]+)\.wd[1-9][0-9]*\.myworkdayjobs\.com$/.test(u.hostname)||u.port||u.username||u.password||u.search||u.hash||
         !/^\/[A-Za-z0-9][A-Za-z0-9_.%-]{0,200}\/job\/[A-Za-z0-9][A-Za-z0-9_.%-]{0,200}\/[A-Za-z0-9][A-Za-z0-9_.%-]{0,200}$/.test(u.pathname)||/%2f|%5c|%00/i.test(u.pathname)||u.href!==e.employerUrl)return null;
      return {source:"employer-posting",scope:"country",verifiedAt:e.verifiedAt,countryCode:e.countryCode,restriction:"listed-locations",employerUrl:u.href};
    }catch{return null;}
  }
  if(e.restriction!==undefined||e.employerUrl!==undefined||(location!==country&&location!==country+" (Remote)"))return null;
  return {source:"employer-posting",scope:"country",verifiedAt:e.verifiedAt,countryCode:e.countryCode};
}

export function eligibleConnectedJobs(raw:unknown, now:Date):ConnectedJob[]{
  if(!raw||typeof raw!=="object"||!("jobs" in raw)||!Array.isArray(raw.jobs)||raw.jobs.length>60)throw new Error("Invalid connected jobs feed");
  const jobs:ConnectedJob[]=[];
  const seen=new Set<string>();
  for(const value of raw.jobs){
    if (!value||typeof value!=="object")continue;
    const id=text(value.id,24),title=text(value.title,180),company=text(value.company,120),location=text(value.location,200);
    if(!id||!ID.test(id)||seen.has(id)||!title||!company||!location||NO_LOCATION.test(location))continue;
    const eligibility=verifiedEligibility(value.eligibility,location,now);
    if(!eligibility)continue;
    const created=dateMs(value.createdAt),posted=dateMs(value.postedAt);
    if(![created,posted].every(t=>Number.isFinite(t)&&t<=now.getTime()&&t>=now.getTime()-MAX_AGE_MS))continue;
    seen.add(id);
    jobs.push({id,title,company,location,eligibility,createdAt:value.createdAt,postedAt:value.postedAt});
  }
  return jobs.sort((a,b)=>Date.parse(b.postedAt)-Date.parse(a.postedAt)||Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id));
}

export function renderConnectedJob(job:ConnectedJob,platform:string,now=new Date()):string {
  if(platform!=="facebook"&&platform!=="linkedin")throw new Error("Unsupported job platform");
  if(!verifiedEligibility(job.eligibility,job.location,now))throw new Error("Unverified geographic eligibility");
  const link=JOB_PORTAL_ORIGIN+"/jobs/"+job.id;
  const source=job.eligibility.employerUrl?"\nEmployer posting: "+job.eligibility.employerUrl:"";
  return platform==="facebook"
    ? "Remote job listing: "+job.title+" at "+job.company+"\nLocation listed: "+job.location+"\nCheck the employer's geographic eligibility and whether applications are still open.\n"+link+source
    : "Featured remote job listing\n"+job.title+" — "+job.company+"\nListed location: "+job.location+"\nOriginal listing date: "+job.postedAt.slice(0,10)+"\nReview the employer's location eligibility and application details: "+link+source;
}

export async function fetchConnectedJobs(now=new Date()):Promise<ConnectedJob[]> {
  const controller = new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const request = (async()=>{
    const response=await fetch(FEED,{cache:"no-store",headers:{Accept:"application/json"},redirect:"error",signal:controller.signal});
    if(!response.ok||!response.headers.get("content-type")?.includes("application/json")||!response.body)throw new Error("Connected jobs feed unavailable");
    const reader=response.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true});let total=0,raw="";
    try{
      while(true){
        const {value,done}=await reader.read(); if(done)break;
        total+=value.byteLength;if(total>MAX_FEED_BYTES){await reader.cancel();throw new Error("Connected jobs feed exceeded size limit");}
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();
    }finally{reader.releaseLock();}
    return eligibleConnectedJobs(JSON.parse(raw),now);
  })();
  try{
    return await Promise.race([request,new Promise<ConnectedJob[]>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error("Connected jobs feed unavailable"));},4500);})]);
  }finally{if(timer)clearTimeout(timer);}
}
