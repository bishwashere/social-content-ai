const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/prompt.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: exportsObject, console: { log() {} }, require: () => ({ PLATFORM_CHARACTER_LIMITS: {} }) });
(async () => {
  const { prompt } = exportsObject;
  const generic = prompt.generateCorePrompt(undefined, 'Private project detail', false);
  assert.ok(generic.includes('Only generate ONE piece of content'));
  assert.ok(generic.includes('generic piece of content'));
  assert.ok(!generic.includes('Private project detail'));
  const related = prompt.generateCorePrompt(undefined, 'Garden app', true);
  assert.ok(related.includes('Only generate ONE piece of content'));
  assert.ok(related.includes('Garden app'));
  const assembled = await prompt.addPlatformSpecifics({ corePrompt: related, platform: 'facebook', characterLimit: 500, userPrompt: 'Introduce our gardening app', extraInformation: { template: 'Fictional app failure story' } });
  assert.ok(assembled.includes('Introduce our gardening app'));
  assert.ok(assembled.includes('requested topic and format take priority'));
  assert.ok(assembled.includes('Do not invent statistics, testimonials'));
  assert.ok(!assembled.includes('MUST follow this exact template'));
  console.log('PASS: core rules, generic/project selection, and campaign topic priority over optional templates');
})().catch(error => { console.error(error); process.exitCode = 1; });
