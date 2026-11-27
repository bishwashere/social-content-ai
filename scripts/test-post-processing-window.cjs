const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, imports = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(code, {
    exports, Date, Intl, console: { log() {}, error() {}, warn() {} },
    require: (name) => imports[name] ?? {},
  });
  return exports;
}
const policy = load('src/lib/post-processing-window.ts');
const cases = [
  ['2026-11-27T15:00:00Z', '2026-11-26T05:00:00Z'],
  ['2026-11-27T04:59:59Z', '2026-11-25T05:00:00Z'],
  ['2026-03-09T16:00:00Z', '2026-03-08T05:00:00Z'],
  ['2026-11-02T17:00:00Z', '2026-11-01T04:00:00Z'],
  ['2027-01-01T17:00:00Z', '2026-12-31T05:00:00Z'],
];
for (const [nowISO, cutoffISO] of cases) {
  const now = new Date(nowISO);
  const { gte, lte } = policy.getPostProcessingWindow(now);
  assert.equal(gte.getTime(), new Date(cutoffISO).getTime());
  assert.equal(lte.getTime(), now.getTime());
  for (const [date, expected] of [[gte, true], [new Date(+gte - 1), false], [now, true], [new Date(+now + 1), false], [new Date('invalid'), false]]) {
    assert.equal(policy.isPostWithinProcessingWindow(date, now), expected);
  }
}
(async () => {
  const queries = [];
  const cron = load('src/app/api/post/route.ts', {
    '@/lib/post-processing-window': policy,
    '@/lib/prisma': { prisma: { scheduledPost: {
      findMany: async (query) => { queries.push(query); return []; },
      count: async () => 0,
    } } },
    '@/lib/catch-api-async-error': { __esModule: true, default: fn => fn },
    '@/middlewares/apply-middleware': { applyMiddleware: fn => fn },
    '@/lib/send-next-response': { sendNextResponse: body => body },
    '@/lib/repeat-campaign': { repeatEndedCampaigns: async () => {} },
    '@/utils/logger': { logger: { log() {}, error() {}, warn() {} } },
  });
  const result = await cron.GET();
  assert.equal(result.status, 200);
  assert.equal(queries.length, 3); // pending, blog recovery, Threads completion
  for (const { where } of queries) {
    assert.ok(where.date.gte instanceof Date);
    assert.ok(where.date.lte instanceof Date);
    assert.equal(+where.date.gte, +policy.getPostProcessingWindow(where.date.lte).gte);
    assert.equal(where.projectId, undefined); // global, not restricted to one project/user
  }
  // Execute actual handlers with mocked DB/network: out-of-window requests must
  // exit after the initial read, before any generation, mutation, or webhook.
  for (const step of ['step-1-fetch-article', 'step-2-generate', 'step-3-send-webhook', 'step-4-finalize']) {
    for (const date of [new Date('2000-01-01'), new Date('2100-01-01')]) {
      let reads = 0;
      const route = load(`src/app/api/blog/${step}/route.ts`, {
        '@/lib/post-processing-window': policy,
        '@/lib/prisma': { prisma: { scheduledPost: { findUnique: async ({ select }) => {
          assert.equal(select.date, true);
          reads++;
          return { id: 'test', date, status: 'processing', meta: {} };
        } } } },
        '@/utils/logger': { logger: { log() {}, error() {}, warn() {} } },
        'next/server': { NextResponse: { json: (body) => body } },
      });
      const result = await route.POST({ json: async () => ({ postId: 'test' }), headers: new Headers() });
      assert.equal(result.reason, 'outside_processing_window', step);
      assert.equal(result.skipped, true);
      assert.equal(reads, 1);
    }
  }
  console.log('PASS: calendar/DST boundaries, all three cron queries, and all four blog routes reject old/future work before side effects');
})().catch(e => { console.error(e); process.exitCode = 1; });
