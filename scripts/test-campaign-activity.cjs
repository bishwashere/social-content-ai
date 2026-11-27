const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const now = new Date();
const future = new Date(now.getTime() + 86400000 * 5);
const past = new Date(now.getTime() - 86400000 * 40);
const rows = [
  { id: 'disabled-future', pausedAt: now, autoPostEnabled: false, startDate: future, totalDays: 30 },
  { id: 'disabled-no-date', pausedAt: now, autoPostEnabled: false, startDate: null, totalDays: 30 },
  { id: 'enabled-future', autoPostEnabled: true, startDate: future, totalDays: 30 },
  { id: 'ended', autoPostEnabled: true, startDate: past, totalDays: 1 },
  { id: 'new-draft', autoPostEnabled: false, startDate: future, totalDays: 30 },
  { id: 'queued', autoPostEnabled: false, startDate: future, totalDays: 30 },
].map((r, i) => ({ ...r, projectId: 'project', createdAt: new Date(now.getTime() - i * 1000), updatedAt: now, platforms: ['facebook'], autoPostPlatforms: [], chats: [] }));
const exportsObject = {};
const prisma = {
  campaignPlanner: { findMany: async args => { assert.equal(args.orderBy.createdAt, 'desc'); return rows; } },
  scheduledPost: { findMany: async args => { assert.equal(args.where.projectId, 'project'); assert.deepEqual(Array.from(args.where.status.in), ['pending', 'processing']); assert.ok(args.where.date.gte); return [{ meta: { campaignId: 'queued' } }, { meta: null }]; } },
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/backend-apis/campaign-planner/campaign-queries.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
  exports: exportsObject, Date, console: { log() {}, error() {} }, require: name => name.includes('post-processing-window') ? { getPostProcessingWindow: () => ({ gte: past }) } : { prisma, s3: {} },
});
(async () => {
  const active = await exportsObject.getCampaignPlannerMetadata('project', 3);
  assert.deepEqual(Array.from(active.chatsGroupedByCampaign, c => c.id), ['enabled-future', 'new-draft', 'queued']);
  assert.equal(active.hasOldCampaigns, true);
  const capped = await exportsObject.getCampaignPlannerMetadata('project', 1);
  assert.equal(capped.chatsGroupedByCampaign.length, 1);
  const older = await exportsObject.getOldCampaigns('project');
  assert.deepEqual(Array.from(older.chatsGroupedByCampaign, c => c.id), ['disabled-future', 'disabled-no-date', 'ended']);
  assert.equal(older.chatsGroupedByCampaign[0].date, rows[0].createdAt);
  console.log('PASS: disabled future/draft campaigns are older, queued campaigns stay active, ended campaigns are older, creation-date ordering and cap preserved');
})().catch(error => { console.error(error); process.exitCode = 1; });
