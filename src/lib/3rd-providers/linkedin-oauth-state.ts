import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const LINKEDIN_OAUTH_STATE_MAX_AGE = 10 * 60;
const STATE_PREFIX = "linkedin-oauth-v1:";
const HEX = /^[a-f\d]{64}$/;
const CONTROL = /[\\\x00-\x1f\x7f]/;
export type LinkedInOAuthState = { nonce:string; session:string; redirectTo:string; expires:number };

function localHostname(host: string){return ["localhost","127.0.0.1","[::1]"].includes(host);}
export function linkedinOAuthOrigin(raw: string | undefined): URL | null {
  if(!raw)return null;
  try {
    const origin=new URL(raw);
    if(origin.username||origin.password||origin.search||origin.hash||origin.pathname!=="/"||
      !(origin.protocol==="https:"||(origin.protocol==="http:"&&localHostname(origin.hostname))))return null;
    return new URL(origin.origin);
  }catch{return null;}
}
export function linkedinStateCookieName(origin:URL){return origin.protocol==="https:"?"__Host-nextpostai-linkedin-oauth":"nextpostai-linkedin-oauth";}
export function linkedinStateCookieOptions(origin:URL,maxAge=LINKEDIN_OAUTH_STATE_MAX_AGE){
  return {httpOnly:true,secure:origin.protocol==="https:",sameSite:"lax" as const,path:"/",maxAge};
}

// Only an ordinary same-origin app navigation can receive the browser after
// OAuth; never an external URL, server API route, or protocol-relative URL.
export function safeLinkedinReturn(raw:string|null,origin:URL):string|null{
  if(raw==null||raw==="")return new URL("/dashboard",origin).toString();
  if(raw.length>1024||raw!==raw.trim()||CONTROL.test(raw)||raw.startsWith("//"))return null;
  if(!raw.startsWith("/")&&!/^https?:\/\//i.test(raw))return null;
  try{
    const dest=new URL(raw,origin);
    if(dest.origin!==origin.origin||dest.username||dest.password||/^\/(api|_next)(?:\/|$)/i.test(dest.pathname))return null;
    // Encoded slashes/backslashes cannot smuggle alternate navigation paths.
    if(/%2f|%5c/i.test(dest.pathname))return null;
    return dest.toString();
  }catch{return null;}
}
function hmac(secret:string,part:string){return createHmac("sha256",secret).update(STATE_PREFIX+part).digest("hex");}
function eq(a:string,b:string){const x=Buffer.from(a);const y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}

// The registered callback URI shape remains identical on authorization and
// code exchange. The destination is taken from the authenticated state cookie,
// never the unsigned return-path query on callback.
export function linkedinCallbackUri(origin:URL,redirectTo:string){
  return new URL("/api/linkedin-login/callback",origin).toString()+"?redirectTo="+encodeURIComponent(redirectTo);
}
export function issueLinkedinOAuthState(origin:URL,redirectTo:string,sessionToken:string,secret:string,now=Date.now()){
  if(!secret||!sessionToken||safeLinkedinReturn(redirectTo,origin)!==redirectTo)throw Error("Invalid OAuth state context");
  const nonce=randomBytes(32).toString("hex");
  const data:LinkedInOAuthState={nonce,session:hmac(secret,"session:"+sessionToken),redirectTo,expires:now+LINKEDIN_OAUTH_STATE_MAX_AGE*1000};
  const body=Buffer.from(JSON.stringify(data),"utf8").toString("base64url");
  return {nonce,cookie:body+"."+hmac(secret,"cookie:"+body)};
}

export function verifyLinkedinOAuthState(args:{origin:URL;cookie:string|undefined;nonce:string|null;returnQuery:string|null;sessionToken:string|undefined;secret:string;now?:number}):LinkedInOAuthState|null{
  const {origin,cookie,nonce,returnQuery,sessionToken,secret,now=Date.now()}=args;
  if(!secret||!sessionToken||!cookie||cookie.length>3000||!nonce||!HEX.test(nonce))return null;
  try{
    const [body,signature,...extra]=cookie.split(".");
    if(extra.length||!body||!signature||!HEX.test(signature)||!eq(signature,hmac(secret,"cookie:"+body)))return null;
    const data=JSON.parse(Buffer.from(body,"base64url").toString("utf8")) as LinkedInOAuthState;
    if(!data||typeof data.nonce!=="string"||!HEX.test(data.nonce)||!eq(nonce,data.nonce)||typeof data.session!=="string"||
      !HEX.test(data.session)||!eq(data.session,hmac(secret,"session:"+sessionToken))||
      !Number.isInteger(data.expires)||data.expires<=now||data.expires>now+LINKEDIN_OAUTH_STATE_MAX_AGE*1000||
      typeof data.redirectTo!=="string"||safeLinkedinReturn(data.redirectTo,origin)!==data.redirectTo||
      returnQuery!==data.redirectTo)return null;
    return data;
  }catch{return null;}
}
