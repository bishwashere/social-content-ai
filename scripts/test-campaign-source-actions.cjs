const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
function load(file,dependencies={}){
 const filename=path.resolve(file),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const req=mod.require.bind(mod);mod.require=name=>name in dependencies?dependencies[name]:req(name);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return mod.exports;
}
const sources=load("src/lib/campaign-sources.ts");
const mix=load("src/lib/campaign-content-mix.ts");
let signedIn=false,owner=true,projectURL="https://www.remoteworkfromanywhere.com",created=[],genCalled=0,currentGoal=sources.CUSTOM_TOPICS_GOAL;
const prisma={
 user:{findUnique:async({where})=>where.email?{id:"owner"}:{id:"owner",remainingChatGenerations:100}},
 projects:{findFirst:async()=>owner?{id:"project",name:"Example",url:projectURL}:null},
 campaignPlanner:{
   findFirst:async()=>({goal:currentGoal}),count:async()=>0,
   create:async({data})=>{created.push(data);return {id:"new",...data,chats:data.chats.create};},
   update:async()=>{throw Error("Existing campaign must not change in this test");},
 },
};
const deps={
 "@/lib/prisma":{prisma},"@/lib/campaign-sources":sources,"@/lib/campaign-content-mix":mix,
 "next/headers":{cookies:async()=>({get:()=>signedIn?{value:"signed"}:null})},
 "@/constants/common":{AUTH_TOKEN_COOKIE_NAME:"auth",INVITED_USER_ROLES:{EDITOR:"editor"}},
 "@/lib/jwt":{verifyJWT:()=>({email:"owner@test.invalid"})},
 "@/lib/campaign-utils":{runCampaignDayGeneration:async props=>{genCalled++;return {success:true,props};}},
};
const crud=load("src/backend-apis/campaign-planner/campaign-crud.ts",deps);
const generation=load("src/backend-apis/campaign-planner/campaign-generation.ts",deps);
const custom=sources.customTopicsPlan("Git\nDebugging");
const connected=sources.connectedDataPlan(2);
const create=(plan,id,user="owner",platforms=["facebook","linkedin"])=>crud.startCampaignPlanner(id,"project","Test",plan,user,platforms);
(async()=>{
 assert.equal((await create(custom)).success,false);
 signedIn=true;
 assert.equal((await create(custom,undefined,"spoof")).success,false);
 owner=false;assert.equal((await create(custom)).success,false);
 owner=true;assert.equal((await create(custom,"existing")).success,false);
 assert.deepEqual(created,[]);
 const r=await create(custom);assert(r.success);assert.equal(created.length,1);assert.equal(r.data.totalDays,2);assert.equal(r.data.goal,"Custom Topics");assert.equal(r.data.chats[0].title,"Git");assert.equal(r.data.chats[1].title,"Debugging");assert(r.data.chats.every(c=>c.status==="PENDING"));
 projectURL="https://unrelated.test";assert.equal((await create(connected)).success,false);
 projectURL="www.remoteworkfromanywhere.com";assert.equal((await create(connected,undefined,"owner",["instagram"])).success,false);
 const q=await create(connected); assert(q.success);assert.equal(q.data.goal,"Connected Data");assert(q.data.chats.every(c=>c.contentFormat===undefined&&Object.keys(c.contents).length===0));
 assert(created.every(record=>record.autoPostEnabled!==true));
 const args={projectId:"project",id:"new",prompt:"example",userId:"owner",day:1,productRelated:false};
 currentGoal=sources.CUSTOM_TOPICS_GOAL;signedIn=false;assert.equal((await generation.generateCampaignChat(args)).success,false);
 signedIn=true;assert.equal((await generation.generateCampaignChat({...args,userId:"spoof"})).success,false);
 owner=false;assert.equal((await generation.generateCampaignChat(args)).success,false);
 owner=true;assert((await generation.generateCampaignChat(args)).success);
 currentGoal=sources.CONNECTED_DATA_GOAL;assert.equal((await generation.generateCampaignChat(args)).success,false);assert.equal(genCalled,1);
 console.log("PASS: signed actor/project scope, source-only draft creation, no existing update/auto-post, real source project gate, connected source cannot call AI.");
})().catch(e=>{console.error(e);process.exitCode=1});
