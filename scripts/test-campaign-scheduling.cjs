const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync("src/lib/campaign-scheduling-core.ts", "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
}}).outputText;

function setup({ credits = 5, blog = false, missingProvider = false, missingMedia = false, failWrite = false, starter = true, goal, incompleteCustom = false, wrongConnectedProject = false, unavailableFeed = false, multipleProviders = false, expiredProvider = false } = {}) {
  const tomorrow = new Date(Date.now() + 2 * 86400000);
  let state = {
    credits, rows: [],
    campaign: {
      id: "demo", projectId: "project", name: "Test", startDate: tomorrow,
      goal: goal || (blog ? "Blog News" : "Marketing"), platforms: goal === "Connected Data" ? ["facebook","linkedin"] : ["facebook","instagram"],
      isStarterCampaign: starter, autoPostEnabled: false,
      blogNewsMetadata: blog ? { topics: ["Test"], angles: ["One"], webhook: "https://example.test", productRelated: true } : null,
      chats: [{ day: 1, status: incompleteCustom||goal==="Connected Data" ? "PENDING" : "GENERATED", contents: incompleteCustom ? {} : { facebook: "test", instagram: "test",linkedin:"old snapshot" }, media: missingMedia ? {} : { instagram: "image" } }],
    },
  };
  const effects = [];
  const prisma = {
    async $transaction(fn) {
      const draft = structuredClone(state);
      const tx = {
        projects: {
          findFirst: async ({where}) => where.id === draft.campaign.projectId && where.OR[0].userId === "user" ? {id:where.id} : null,
          findUnique: async () => ({url:wrongConnectedProject?"https://example.test":"https://www.remoteworkfromanywhere.com"}),
        },
        campaignPlanner: {
          findFirst: async ({where}) => where.projectId === draft.campaign.projectId && where.id === draft.campaign.id ? draft.campaign : null,
          update: async ({data}) => { effects.push("enable"); Object.assign(draft.campaign, data); },
        },
        user: {
          findUnique: async () => ({ remainingChatGenerations: draft.credits }),
          updateMany: async ({where, data}) => {
            if (draft.credits < where.remainingChatGenerations.gte) return {count: 0};
            effects.push("debit"); draft.credits -= data.remainingChatGenerations.decrement; return {count: 1};
          },
        },
        projectToOAuthProvider: {
          findFirst: async ({where}) => missingProvider && where.oauthProvider.platform === "instagram" ? null : {oauthProviderId: where.oauthProvider.platform},
          findMany: async ({where}) => missingProvider ? [] : Array.from({length:multipleProviders?2:1},(_,i)=>({oauthProviderId:where.oauthProvider.platform+i,oauthProvider:{expiresAt:expiredProvider?Date.now()-10:null}})),
        },
        scheduledPost: {
          findMany: async ({where}) => draft.rows.filter(row => row.projectId === where.projectId && row.status === where.status),
          createMany: async ({data}) => {
            effects.push("queue");
            draft.rows.push(...data);
            if (failWrite) throw new Error("Simulated queue write failure");
            return {count: data.length};
          },
        },
      };
      const result = await fn(tx);
      state = draft; // No commit if any operation threw.
      return result;
    },
  };
  const exported = {};
  vm.runInNewContext(code, {
    Date, Intl, URL, console: { error() {}, log() {} }, exports: exported,
    require(id) {
      if (id === "server-only") return {};
      if (id === "@/constants/common") return { INVITED_USER_ROLES: { EDITOR: "editor" } };
      if (id === "@/lib/prisma") return {prisma};
      if (id === "@/constants/platforms") return { PLATFORM_IDS: { X: "x", INSTAGRAM: "instagram" } };
      if (id === "@/lib/campaign-sources") return {CONNECTED_DATA_GOAL:"Connected Data", CUSTOM_TOPICS_GOAL:"Custom Topics",CONNECTED_DATA_PLATFORMS:["facebook","linkedin"],REMOTE_JOBS_SOURCE:"remote-work-from-anywhere"};
      if (id === "@/lib/connected-job-source") return {fetchConnectedJobs:async()=>{if(unavailableFeed)throw Error("feed offline");return [];}};

      throw new Error("Unexpected module: " + id);
    },
  });
  const args = {campaignId:"demo", projectId:"project", userId:"user", autoPostTime:"12:00", timezone:"UTC", platforms:goal==="Connected Data"?["facebook","linkedin"]:["facebook","instagram"]};
  return { run: (overrides = {}) => exported.scheduleCampaign({...args, ...overrides}, blog),
    state: () => structuredClone(state), effects };
}

(async () => {
  for (const blog of [false,true]) {
    const low = setup({ credits:0, blog });
    const unchanged = low.state();
    const denied = await low.run();
    assert.equal(denied.success,false); assert.equal(denied.scheduledCount,0);
    assert.match(denied.errors[0], /You need 2 coins/);
    assert.deepEqual(low.state(),unchanged); assert.deepEqual(low.effects,[]);

    const success = setup({ blog });
    const first = await success.run();
    assert.equal(first.success,true); assert.equal(first.scheduledCount,blog ? 1 : 2);
    assert.equal(success.state().credits,3);
    assert.equal(success.state().campaign.autoPostEnabled,true);
    assert.equal(success.state().campaign.isStarterCampaign,false);
    if (blog) assert.equal(success.state().campaign.blogNewsMetadata.productRelated,true);
    const second = await success.run();
    assert.equal(second.success,true);
    assert.equal(success.state().rows.length,blog ? 1 : 2);
    assert.equal(success.state().credits,3);
    const prior = success.state();
    assert.equal((await success.run({autoPostTime:"13:00"})).success,false);
    assert.deepEqual(success.state(),prior);

    const failure = setup({ blog, failWrite:true });
    const before = failure.state();
    assert.equal((await failure.run()).success,false);
    assert.deepEqual(failure.state(),before);
    assert.deepEqual(failure.effects,["debit","enable","queue"]);
  }
  for (const options of [{missingProvider:true},{missingMedia:true}]) {
    const invalid = setup(options);
    const before = invalid.state();
    assert.equal((await invalid.run()).success,false);
    assert.deepEqual(invalid.state(),before);
    assert.deepEqual(invalid.effects,[]);
  }
  const regular = setup({ starter:false, credits:0 });
  assert.equal((await regular.run({userId:undefined})).success,true);
  assert.equal(regular.state().credits,0);
  const wrongUser = setup();
  assert.equal((await wrongUser.run({userId:"unrelated-user"})).success,false);
  assert.deepEqual(wrongUser.effects,[]);
  const wrongProject = setup();
  assert.equal((await wrongProject.run({projectId:"other"})).success,false);
  assert.equal(wrongProject.state().rows.length,0);
  const connection=setup({goal:"Connected Data",credits:0});
  assert.equal((await connection.run()).success,true);
  const connectedRows=connection.state().rows;
  assert.equal(connectedRows.length,2);
  assert(connectedRows.every(r=>r.content===""&&r.meta.source==="remote-work-from-anywhere"));
  assert.equal(connection.state().credits,0);
  assert.equal((await connection.run()).success,true);
  assert.equal(connection.state().rows.length,2);
  for(const opts of [{wrongConnectedProject:true},{unavailableFeed:true}]){
    const s=setup({goal:"Connected Data",...opts});const before=s.state();
    assert.equal((await s.run()).success,false);assert.deepEqual(s.state(),before);
  }
  const unsupported=setup({goal:"Connected Data"});
  assert.equal((await unsupported.run({platforms:["facebook","instagram"]})).success,false);
  for(const opts of [{multipleProviders:true},{expiredProvider:true}]){
    const s=setup({goal:"Connected Data",...opts});assert.equal((await s.run()).success,false);assert.equal(s.state().rows.length,0);
  }
  const incomplete=setup({goal:"Custom Topics",incompleteCustom:true});
  assert.equal((await incomplete.run()).success,false);assert.equal(incomplete.state().rows.length,0);
  // The public action must use the signed cookie identity, not a supplied user ID.
  const actionSource = fs.readFileSync("src/backend-apis/campaign-planner/campaign-scheduling.ts", "utf8");
  const actionCode = ts.transpileModule(actionSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }}).outputText;
  let signedIn = false;
  const actionCalls = [];
  const actions = {};
  vm.runInNewContext(actionCode, {
    exports: actions, require(id) {
      if (id === "next/headers") return {cookies: async () => ({get: () => signedIn ? {value:"signed-session"} : undefined})};
      if (id === "@/constants/common") return {AUTH_TOKEN_COOKIE_NAME:"session"};
      if (id === "@/lib/jwt") return {verifyJWT: () => ({email:"qa@example.test"})};
      if (id === "@/lib/prisma") return {prisma:{user:{findUnique:async()=>({id:"signed-user"})}}};
      if (id === "@/lib/campaign-scheduling-core") return {scheduleCampaign:async(args,blog)=>{actionCalls.push({userId:args.userId,blog});return {success:true,scheduledCount:1,errors:[]};}};
      throw new Error("Unexpected module: " + id);
    }, process:{env:{JWT_SECRET:"test-only"}},
  });
  assert.equal((await actions.scheduleCampaignPosts({userId:"spoofed"})).success,false);
  assert.deepEqual(actionCalls,[]);
  signedIn = true;
  assert.equal((await actions.scheduleCampaignPosts({userId:"spoofed"})).success,true);
  assert.equal((await actions.scheduleCampaignTasks({userId:"spoofed"})).success,true);
  assert.equal(actionCalls[0].userId,"signed-user");
  assert.equal(actionCalls[1].userId,"signed-user");
  assert.equal(actionCalls[0].blog,false);
  assert.equal(actionCalls[1].blog,true);
  const ui = fs.readFileSync("src/app/(pages)/project/[id]/campaign/core/campaign-planner.tsx","utf8");
  assert.equal(ui.includes("autoPostEnabled: true"),false,"UI must no longer enable auto-post before server scheduling");

  console.log("PASS: actual scheduler with isolated transaction mock: credits, queue, auto-post, retry, rollback, invalid platform/media, regular campaign and project scope.");
})().catch(e => { console.error(e); process.exitCode = 1; });
