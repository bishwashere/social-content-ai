const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const today = new Date(2026, 10, 30);
const base = { projectId: 'project', startDate: new Date(2026, 10, 1), repeatNextMonth: false, chats: [{ day: 30, status: 'GENERATED' }] };
const campaigns = [
  { ...base, id: 'paused', name: 'Paused November campaign', pausedAt: new Date(2026, 10, 27), autoPostEnabled: false },
  { ...base, id: 'active', name: 'Active one-time campaign', pausedAt: null, autoPostEnabled: true },
  { ...base, id: 'draft', name: 'Unpaused draft', autoPostEnabled: false },
  { ...base, id: 'ended', name: 'Ended campaign', chats: [{ day: 29 }] },
];
function executeSection(file, start, end, context) {
  const source = fs.readFileSync(file, 'utf8');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'Expected production alert section');
  const code = ts.transpileModule(source.slice(from, to), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { console: { log() {} }, Date, ...context });
}
const tasksByType = {};
executeSection('src/app/api/your-today/route.ts', '// 3. Check for campaigns ending soon', '// Mark this project as processed', {
  campaignsByProject: new Map([['project', campaigns]]), projectId: 'project', projectName: 'Project', today,
  tasksByType, projectsWithCampaignAlerts: new Set(), userRole: 'admin',
});
assert.deepEqual(Array.from(tasksByType.campaign_ending_soon.projects, p => p.campaignId), ['active', 'draft']);
const tasks = [];
executeSection('src/app/api/dashboard-chat/route.ts', '// Campaigns needing content', '// Scheduled for today', {
  campaigns, today, tasks, nameMap: new Map([['project', 'Project']]),
});
assert.equal(tasks.length, 2);
assert.ok(tasks.every(t => t.type === 'campaign_ending_soon' && !t.description.includes('Paused')));
console.log('PASS: paused and ended campaigns do not alert; active one-time campaigns and unpaused drafts still do');
