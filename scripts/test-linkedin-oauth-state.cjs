const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
function load(file,dependencies={}){
 const filename=path.resolve(file),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const req=mod.require.bind(mod);mod.require=name=>name in dependencies?dependencies[name]:req(name);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return mod.exports;
}
const helper=load("src/lib/3rd-providers/linkedin-oauth-state.ts",{"server-only":{}});
const origin=helper.linkedinOAuthOrigin("https://www.nextpostai.com"),secret="fake-test-secret",session="synthetic-session-a",now=1000000;
const destination="https://www.nextpostai.com/project/valid?tab=campaign#draft";
assert.equal(helper.linkedinCallbackUri(origin),"https://www.nextpostai.com/api/linkedin-login/callback");
assert.equal(helper.linkedinCallbackUri(helper.linkedinOAuthOrigin("http://localhost:3005")),"http://localhost:3005/api/linkedin-login/callback");
assert(origin);
assert.equal(helper.safeLinkedinReturn("/project/valid?tab=campaign#draft",origin),destination);
assert.equal(helper.safeLinkedinReturn(destination,origin),destination);
assert.equal(helper.safeLinkedinReturn(null,origin),"https://www.nextpostai.com/dashboard");
for(const bad of ["//attacker.invalid","https://attacker.invalid","https://www.nextpostai.com@attacker.invalid","https://attacker.invalid@www.nextpostai.com","http://www.nextpostai.com","https://www.nextpostai.com:8443","/\\attacker.invalid","/api/auth/session","/api%2Fauth","/x%5Cfoo"," javascript:alert(1)","javascript:alert(1)","https://www.nextpostai.com.evil.invalid"]){
 assert.equal(helper.safeLinkedinReturn(bad,origin),null,bad);
}
assert.equal(helper.linkedinOAuthOrigin("http://localhost:3005").origin,"http://localhost:3005");
assert.equal(helper.linkedinOAuthOrigin("http://www.nextpostai.com"),null);
assert.equal(helper.linkedinOAuthOrigin("https://evil@www.nextpostai.com"),null);
assert.equal(helper.linkedinStateCookieName(origin),"__Host-nextpostai-linkedin-oauth");
assert.deepEqual(helper.linkedinStateCookieOptions(origin),{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:600});
const issued=helper.issueLinkedinOAuthState(origin,destination,session,secret,now);
const args={origin,cookie:issued.cookie,nonce:issued.nonce,sessionToken:session,secret,now};
assert.equal(helper.verifyLinkedinOAuthState(args).redirectTo,destination);
for(const bad of [{cookie:undefined},{nonce:null},{nonce:"a".repeat(64)},{cookie:issued.cookie+"x"},{sessionToken:"synthetic-session-b"},{secret:"different-secret"},{now:now+600000},{now:now-1000}]){
 assert.equal(helper.verifyLinkedinOAuthState({...args,...bad}),null,JSON.stringify(bad));
}
const oldEnv={NEXTAUTH_URL:process.env.NEXTAUTH_URL,JWT_SECRET:process.env.JWT_SECRET,AUTH_LINKEDIN_ID:process.env.AUTH_LINKEDIN_ID,AUTH_LINKEDIN_SECRET:process.env.AUTH_LINKEDIN_SECRET};
Object.assign(process.env,{NEXTAUTH_URL:origin.origin,JWT_SECRET:secret,AUTH_LINKEDIN_ID:"fake-client",AUTH_LINKEDIN_SECRET:"fake-secret"});
let exchanges=0,upserts=0,linked=0,dbReads=0,failToken=false,denyUser=false,returnedOrg=true;
const oldFetch=global.fetch;
global.fetch=async(url,options)=>{
 exchanges++;assert.equal(url,"https://www.linkedin.com/oauth/v2/accessToken");assert.equal(options.body.get("redirect_uri"),helper.linkedinCallbackUri(origin));
 if(failToken)return {ok:false};
 return {ok:true,json:async()=>({access_token:"fake-access-only",expires_in:3600,refresh_token:"fake-refresh-only"})};
};
function response(destination,status=307){
 return {destination:String(destination),status,cookieWrites:[],headers:new Map(),
 cookies:{set(name,value,opts){this.parent.cookieWrites.push({name,value,opts})}}};
}
const NextResponse={redirect(url){const r=response(url);r.cookies.parent=r;return r;},json(value,{status}){const r=response("",status);r.cookies.parent=r;r.value=value;return r;}};
const prisma={
 user:{findUnique:async()=>{dbReads++;return denyUser?null:{id:"fake-user"};}},
 oauthProvider:{upsert:async({where,update,create})=>{upserts++;assert.equal(where.userId_pageId_platform.pageId,"123");assert.equal(update.userId,"fake-user");assert.equal(create.accessToken,"encrypted-fixture");return {id:"fixture-provider"};}},
};
const deps={"next/server":{NextResponse},"@/constants/common":{AUTH_TOKEN_COOKIE_NAME:"social-ai-token"},"@/lib/jwt":{verifyJWT:token=>token===session||token==="synthetic-session-b"?{id:"fake-user",email:"fixture@example.test"}:null},"@/lib/3rd-providers/linkedin-oauth-state":helper,
 "@/lib/prisma":{prisma},"@/prisma/client":{},"@/lib/3rd-providers/linkedin":{Linkedin:class{async getMyPages(){return returnedOrg?[{id:"123",name:"Test Page",logo:""}]:[];}}},
 "@/server-actions/auto-link-oauth-providers":{autoLinkProviderToAllProjects:async()=>{linked++;}},
 "@/backend-apis/encryption":{encryptTokenFields:()=>({accessToken:"encrypted-fixture",refreshToken:"encrypted-refresh-fixture"})},
};
const auth=load("src/app/api/linkedin-login/auth/route.ts",deps),callback=load("src/app/api/linkedin-login/callback/route.ts",deps);
const jar=new Map([["social-ai-token",session]]);
const request=url=>({url,nextUrl:new URL(url),cookies:{get:name=>jar.has(name)?{value:jar.get(name)}:undefined}});
const cookieName=helper.linkedinStateCookieName(origin);
function applyCookies(res){for(const x of res.cookieWrites){if(x.opts.maxAge===0)jar.delete(x.name);else jar.set(x.name,x.value);}}
async function authorize(){
 const r=await auth.GET(request(origin.origin+"/api/linkedin-login/auth?redirectTo="+encodeURIComponent(destination)));
 assert.equal(new URL(r.destination).origin,"https://www.linkedin.com");
 assert.equal(new URL(r.destination).searchParams.get("redirect_uri"),helper.linkedinCallbackUri(origin));
 assert.equal(r.cookieWrites[0].name,cookieName);assert.equal(r.cookieWrites[0].opts.httpOnly,true);assert.equal(r.cookieWrites[0].opts.secure,true);
 applyCookies(r);return new URL(r.destination).searchParams.get("state");
}
function callbackUrl(state,returnTo,withCode=true){return origin.origin+"/api/linkedin-login/callback?state="+state+(returnTo?"&redirectTo="+encodeURIComponent(returnTo):"")+(withCode?"&code=synthetic-code":"");}
(async()=>{
 const invalid=await auth.GET(request(origin.origin+"/api/linkedin-login/auth?redirectTo="+encodeURIComponent("https://attacker.invalid")));
 assert.equal(invalid.destination,origin.origin+"/dashboard");assert.equal(invalid.cookieWrites.length,0);
 const noState=await callback.GET(request(callbackUrl("a".repeat(64))));assert.equal(noState.destination,origin.origin+"/dashboard");assert.equal(exchanges,0);
 let state=await authorize();
 let res=await callback.GET(request(callbackUrl("b".repeat(64))));applyCookies(res);assert.equal(exchanges,0);assert(!jar.has(cookieName));
 state=await authorize();
 res=await callback.GET(request(callbackUrl(state,"https://attacker.invalid")));applyCookies(res);assert.equal(exchanges,0);assert.equal(res.destination,origin.origin+"/dashboard");
 state=await authorize();jar.set("social-ai-token","synthetic-session-b");
 res=await callback.GET(request(callbackUrl(state)));applyCookies(res);assert.equal(exchanges,0);
 jar.set("social-ai-token",session);
 state=await authorize();
 // Valid denial returns only to signed destination and consumes state without exchange.
 res=await callback.GET(request(callbackUrl(state,undefined,false)+"&error=access_denied"));applyCookies(res);assert.equal(exchanges,0);assert.equal(res.destination,destination);
 state=await authorize();denyUser=true;
 res=await callback.GET(request(callbackUrl(state)));applyCookies(res);assert.equal(exchanges,0);assert.equal(upserts,0);
 denyUser=false;state=await authorize();failToken=true;
 res=await callback.GET(request(callbackUrl(state)));applyCookies(res);assert.equal(exchanges,1);assert.equal(upserts,0);assert(!jar.has(cookieName));
 failToken=false;state=await authorize();returnedOrg=false;
 res=await callback.GET(request(callbackUrl(state)));applyCookies(res);assert.equal(exchanges,2);assert.equal(upserts,0);
 returnedOrg=true;state=await authorize();
 res=await callback.GET(request(callbackUrl(state)));applyCookies(res);assert.equal(res.destination,destination);assert.equal(exchanges,3);assert.equal(upserts,1);assert.equal(linked,1);assert(!jar.has(cookieName));
 // Repeat the browser callback with the same state/code after deletion: no re-exchange.
 res=await callback.GET(request(callbackUrl(state)));assert.equal(exchanges,3);assert.equal(upserts,1);assert.equal(res.destination,origin.origin+"/dashboard");
 console.log("PASS: signed HttpOnly secure state, same-origin return whitelist, expiry/session binding, invalid/mismatched/external state rejected before any token exchange, valid callback, denial/error and cleared-cookie replay; all token/DB requests mocked.");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{global.fetch=oldFetch;for(const [k,v] of Object.entries(oldEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
