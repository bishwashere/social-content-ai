const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, imports = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
    { exports, console, require: name => { if (!(name in imports)) throw Error(name); return imports[name]; } });
  return exports;
}
const mix = load('src/lib/campaign-content-mix.ts');
const sources = load('src/lib/campaign-sources.ts');
for (let n = 1; n <= 60; n++) for (let seed = 0; seed < 30; seed++) {
  const days = Array.from({ length: n }, (_, i) => i * 2 + 1);
  const result = [...mix.planCampaignContentMix(days, String(seed)).values()];
  assert.equal(result.length, n);
  assert.equal(result.filter(f => f === 'text_card').length, Math.round(n * .2));
  assert.equal(result.filter(f => f === 'short').length, Math.round(n * .3));
  for (let i = 1; i < n; i++) {
    assert.ok(!(result[i] === 'text_card' && result[i - 1] === 'text_card'));
    if (i > 1) assert.ok(!(result[i] === result[i - 1] && result[i] === result[i - 2]));
  }
  assert.deepEqual([...mix.planCampaignContentMix(days, String(seed)).values()], result);
}
assert.ok(mix.isTextCardEligible('What are you growing this season?'));
for (const text of ['', 'x'.repeat(241), 'word '.repeat(41), 'Visit [Website]', 'Visit https://example.com', 'a\nb\nc\nd\ne']) assert.ok(!mix.isTextCardEligible(text));
let saved, calls = 0, aiPrompt, text = 'What are you growing this season?';
const chat = { id: 'chat', day: 1, contentFormat: 'text_card', media: {}, automaticCardMedia: {} };
const campaign = { platforms: ['facebook'], goal: 'Growing Followers', chats: [chat], isStarterCampaign: true };
const prisma = {
  user: { findFirst: async () => ({ id: 'user' }) },
  campaignPlanner: { findFirst: async () => campaign },
  projects: { findFirst: async () => ({ name: 'Garden', description: 'Gardening app' }) },
  projectsSubredditData: { findFirst: async () => null },
  subredditPopularPosts: { findFirst: async () => null },
  template: { count: async () => 0, findFirst: async () => null },
  campaignChat: { update: async ({ data }) => { saved = data; } },
};
const lib = load('src/lib/campaign-utils.ts', {
  '@/lib/campaign-content-mix': mix, '@/lib/prisma': { prisma }, '@/lib/campaign-sources': sources,
  '@/lib/ai': { AI: class { async generateContent(args) { aiPrompt = args.userPrompt; return { facebook: text }; } } },
  '@/lib/clean-ai-text': { cleanAIGeneratedText: x => x },
  '@/lib/getRandomInRange': { getRandomInRange: () => 0 },
  '@/lib/placeholders': { getProjectPlaceholders: () => ({}) },
  '@/constants/platforms': { PLATFORM_IDS: { FACEBOOK: 'facebook', X: 'x', LINKEDIN: 'linkedin', THREADS: 'threads', INSTAGRAM: 'instagram', TIKTOK: 'tiktok' } },
  '@/backend-apis/text-image/actions': { generateTextCardImage: async () => { calls++; return { success: true, mediaKey: 'generated-card' }; } },
});
(async () => {
  const props = { projectId: 'project', campaignId: 'campaign', userId: 'user', day: 1, prompt: 'Seasonal question', productRelated: true };
  assert.ok((await lib.runCampaignDayGeneration(props)).success);
  assert.equal(calls, 1);
  assert.equal(saved.media.facebook, 'generated-card');
  assert.ok(aiPrompt.includes('optional text-card opportunity'));
  chat.media = { facebook: 'generated-card', linkedin: 'user-upload' };
  chat.automaticCardMedia = { facebook: 'generated-card' };
  text = 'Long explanation. '.repeat(30);
  await lib.runCampaignDayGeneration(props);
  assert.equal(calls, 1, 'Long content should not generate a card');
  assert.equal(saved.media.facebook, undefined, 'Stale generated card removed');
  assert.equal(saved.media.linkedin, 'user-upload', 'User media preserved');
  assert.equal(saved.contents.facebook, text, 'Long copy is not truncated');
  chat.contentFormat = 'short'; text = 'A short tip.';
  await lib.runCampaignDayGeneration(props);
  assert.equal(calls, 1, 'Short text days stay text');
  campaign.goal = 'Custom Topics'; chat.title = 'Git commits: meaningful descriptions'; text = 'Make Git commits readable.';
  const custom=await lib.runCampaignDayGeneration({...props,prompt:'UNRELATED CLIENT PROMPT',skipTextCard:true});
  assert(custom.success);assert(aiPrompt.includes('Git commits: meaningful descriptions'));assert(!aiPrompt.includes('UNRELATED CLIENT PROMPT'));
  assert(aiPrompt.includes('not a product advertisement'));
  campaign.goal='Connected Data';
  const connected=await lib.runCampaignDayGeneration(props);
  assert.equal(connected.success,false);
  console.log('PASS: stable mixed formats, optional cards, custom topic grounding, connected jobs cannot use AI generation');
})().catch(e => { console.error(e); process.exitCode = 1; });

// Exercise the cron helper itself: generated cards must survive just-in-time scheduling.
const route = fs.readFileSync('src/app/api/post/route.ts', 'utf8').replace(/\r\n/g, '\n');
const helperSource = route.slice(route.indexOf('async function tryAutoGenerateCampaignContent'), route.indexOf('/**\n * Process pending scheduled posts'));
const cronExports = {};
let existing = false;
const cronChat = { id: 'chat', title: 'Question', contents: {}, media: {}, planner: { project: { user: { id: 'owner' } } } };
vm.runInNewContext(ts.transpileModule(helperSource + '\nexports.run = tryAutoGenerateCampaignContent;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, {
  exports: cronExports, logger: { log() {}, error() {} },
  prisma: { campaignChat: {
    findFirst: async () => existing ? { ...cronChat, contents: { x: 'Saved text' }, media: { x: 'saved-card' } } : cronChat,
    findUnique: async () => ({ contents: { x: 'Generated text' }, media: { x: 'new-card' } }),
  } },
  runCampaignDayGeneration: async () => ({ success: true }),
});
(async () => {
  const post = { id: 'post', projectId: 'project', platform: 'twitter', meta: { campaignId: 'campaign', day: 1 } };
  let result = await cronExports.run(post);
  assert.equal(result.content, 'Generated text'); assert.equal(result.media, 'new-card');
  existing = true; result = await cronExports.run(post);
  assert.equal(result.media, 'saved-card');
  console.log('PASS: scheduled generation carries card media, including x/twitter aliases');
})().catch(e => { console.error(e); process.exitCode = 1; });
