const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript"),{EventEmitter}=require("node:events");
function load(file,dependencies={}){
 const filename=path.resolve(file),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const req=mod.require.bind(mod);mod.require=name=>name in dependencies?dependencies[name]:req(name);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return mod.exports;
}
const api=load("src/lib/3rd-providers/linkedin-api.ts");
assert.equal(api.LINKEDIN_API_VERSION,"202611");
assert.equal(api.LINKEDIN_RESTLI_PROTOCOL,"2.0.0");
const role=(id,role,state="APPROVED",target=false)=>({role,state,[target?"organizationTarget":"organization"]:"urn:li:organization:"+id});
assert.deepEqual(api.approvedOrganicOrganizationIds([role("10","ADMINISTRATOR"),role("11","CONTENT_ADMINISTRATOR","APPROVED",true),role("12","CONTENT_ADMIN"),role("10","ADMINISTRATOR"),role("13","DIRECT_SPONSORED_CONTENT_POSTER"),role("14","ANALYST"),role("15","ADMINISTRATOR","REQUESTED"),role("16","CONTENT_ADMINISTRATOR","REVOKED"),role("../x","ADMINISTRATOR")]),["10","11","12"]);
assert.equal(api.linkedInPostUrn("urn:li:ugcPost:123"),"urn:li:ugcPost:123");
assert.equal(api.linkedInPostUrn("urn:li:share:123"),"urn:li:share:123");
assert.equal(api.linkedInPostUrn("https://example.test"),undefined);
assert.equal(api.linkedInShareStatsPath("10","urn:li:share:123"),"/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A10&shares=List(urn%3Ali%3Ashare%3A123)");
assert.equal(api.linkedInShareStatsPath("10","urn:li:ugcPost:456"),"/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A10&ugcPosts[0]=urn%3Ali%3AugcPost%3A456");
assert.equal(api.linkedInShareStatsPath("10","bad"),null);
let options,calls=[],binaryCall;
function record(method,url,body){
 calls.push({method,url,body});
 if(url==="/rest/organizationAcls"){
  if(body.params.start===0)return {data:{elements:[role("10","ADMINISTRATOR"),role("99","ANALYST"),role("88","ADMINISTRATOR","REVOKED")],paging:{links:[{rel:"next"}]}}};
  return {data:{elements:[role("11","CONTENT_ADMINISTRATOR","APPROVED",true),role("10","ADMINISTRATOR")],paging:{links:[]}}};
 }
 if(url.startsWith("/rest/organizations/")){const id=url.split("/").pop();return {data:{id,localizedName:"Page "+id,logoV2:{original:"urn:li:digitalmediaAsset:abc"}}};}
 if(url==="/v2/me")return {data:{id:"profile"}};
 if(url==="/rest/images?action=initializeUpload")return {data:{value:{uploadUrl:"https://fixture.invalid/upload",image:"urn:li:image:asset"}}};
 if(url.startsWith("/rest/images/"))return {data:{downloadUrl:"https://fixture.invalid/image"}};
 if(url==="/rest/posts"&&method==="POST")return {status:201,data:"",headers:{"x-restli-id":"urn:li:share:123"}};
 if(url.startsWith("/rest/posts?author="))return {data:{elements:[{id:"urn:li:share:123",commentary:"First",createdAt:1},{id:"urn:li:ugcPost:456",commentary:"Second",createdAt:2}]}};
 if(url.startsWith("/rest/organizationalEntityShareStatistics?"))return {data:{elements:[{totalShareStatistics:{likeCount:1,impressionCount:12}}]}};
 if(url.startsWith("/rest/networkSizes/"))return {data:{firstDegreeSize:20}};
 throw Error("Unexpected HTTP "+method+" "+url);
}
const client=Object.assign(async url=>record("GET",url),{get:async(url,config)=>record("GET",url,config),post:async(url,body)=>record("POST",url,body)});
const axios={create:opts=>{options=opts;return client},put:async(url,body,config)=>{binaryCall={url,body,config};return {status:201}}};
const {Linkedin}=load("src/lib/3rd-providers/linkedin.ts",{
 axios,https:{get:(_url,cb)=>{const emitter=new EventEmitter();cb(emitter);queueMicrotask(()=>{emitter.emit("data",Buffer.from("fixture bytes"));emitter.emit("end")});}},
 "../s3":{s3:{getSignedUrlForExternalApi:async()=> "https://fixture.invalid/file"}},
 "@/backend-apis/encryption":{decryptToken:()=> "FIXTURE_TOKEN",encryptTokenFields:()=>{}},
 "@/lib/prisma":{prisma:{}},"./linkedin-api":api
});
(async()=>{
 const provider=new Linkedin({accessToken:"never-a-real-secret",expiresAt:0});
 assert.equal(options.headers["LinkedIn-Version"],"202611");
 assert.equal(options.headers["X-Restli-Protocol-Version"],"2.0.0");
 assert.equal(options.baseURL,"https://api.linkedin.com");
 assert.deepEqual((await provider.getMyPages()).map(p=>p.id),["10","11"]);
 assert.deepEqual(calls.filter(c=>c.url==="/rest/organizationAcls").map(c=>c.body.params.start),[0,100]);
 assert(calls.filter(c=>c.url==="/rest/organizationAcls").every(c=>c.body.params.state==="APPROVED"));
 assert.equal((await provider.getMyProfile()).id,"profile");
 assert.equal(await provider.getImage("urn:li:image:asset"),"https://fixture.invalid/image");
 const sent=await provider.postToPage("10","fixture, never sent",null);
 assert.equal(sent.id,"urn:li:share:123");
 const post=calls.find(c=>c.method==="POST"&&c.url==="/rest/posts");
 assert.equal(post.body.author,"urn:li:organization:10");
 assert.equal(post.body.lifecycleState,"PUBLISHED");
 const imageSent=await provider.postToPage("10","fixture image", "local-fixture");
 assert.equal(imageSent.id,"urn:li:share:123");
 assert.equal(calls.filter(c=>c.method==="POST"&&c.url==="/rest/posts")[1].body.content.media.id,"urn:li:image:asset");
 assert.equal(binaryCall.config.headers["LinkedIn-Version"],undefined);
 assert.equal((await provider.getMyPostInsights("10")).length,2);
 assert(calls.some(c=>c.url===api.linkedInShareStatsPath("10","urn:li:share:123")));
 assert(calls.some(c=>c.url===api.linkedInShareStatsPath("10","urn:li:ugcPost:456")));
 assert.equal(await provider.getFollowersCount("10"),20);
 assert(!calls.some(c=>c.url.includes("/v2/organizationalEntityShareStatistics")));
 console.log("PASS: supported version/Rest.li header, approved organic-role pagination, exact org identities, post 201 ID header, images, statistics and followers; every HTTP call mocked.");
})().catch(e=>{console.error(e);process.exitCode=1});
