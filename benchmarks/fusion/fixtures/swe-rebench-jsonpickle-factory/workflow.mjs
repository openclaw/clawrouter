import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anchoredSourceLines, applyAnchoredEdits } from '../../../../scripts/fusion-anchored-edits.mjs';
import { runEditUnionWorkflow } from '../../../../scripts/fusion-edit-union-workflow.mjs';

const [checkout, archive, python] = process.argv.slice(2);
const data = JSON.parse(readFileSync(new URL('./case.json', import.meta.url)));
const { file, groups, actors } = data;
const target = join(checkout, file);
const task = { editPaths: [file] };
const programs = { parent: readFileSync(target, 'utf8') };
const changes = new Map();
const observations = new Map();
const sha = text => createHash('sha256').update(text).digest('hex');
function measure(content) {
  const key = sha(content);
  if (!observations.has(key)) {
    writeFileSync(target, content);
    writeFileSync(join(archive, key), content);
    const result = execFileSync(python, ['-I', '-B', join(import.meta.dirname, 'consumers.py'), checkout],
      { encoding: 'utf8', timeout: 30000 });
    observations.set(key, JSON.parse(result));
  }
  return observations.get(key);
}
function validateProgram(id) {
  const content = programs[id], expected = data.expected[id];
  assert.equal(sha(content), expected.utilSha256, id);
  const { mappings, factories } = measure(content);
  assert.deepEqual(Object.keys(mappings).sort(), Object.values(groups).flat().sort());
  assert.equal(Object.keys(factories).length, 8);
  const failures = Object.keys(mappings).filter(k => mappings[k] !== 'pass').sort();
  const passes = Object.keys(factories).filter(k => factories[k]).sort();
  assert.deepEqual(failures, [...expected.failedMappings].sort(), id);
  assert.deepEqual(passes, [...expected.passedFactories].sort(), id);
}
validateProgram('parent');
for (const [id, actor] of Object.entries(actors)) {
  const base = programs[actor.source];
  const lines = anchoredSourceLines(base);
  const edits = actor.edits.map(({ path, start, end, replace }) => {
    assert.equal(path, file);
    const search = lines.slice(start - 1, end).join('');
    if (replace && search.endsWith('\n') && !replace.endsWith('\n')) replace += '\n';
    return { path, startLine: start, search, replace };
  });
  changes.set(id, edits);
  programs[id] = edits.length ? applyAnchoredEdits(task, [{ path: file, content: base }],
    { [file]: data.expected[actor.source].utilSha256 }, edits)[0].content : base;
  validateProgram(id);
}
const pools = { direct: ['direct'], cross: ['cross'], panel: ['direct', 'cross'],
  revisions: ['neutral', 'witness'], guards: ['guard_direct', 'guard_cross'] };
const policies = {};
for (const [id, pool] of Object.entries(pools)) {
  const development = id === 'guards' || id === 'revisions';
  const base = actors[pool[0]].source;
  assert.ok(pool.every(actor => actors[actor].source === base));
  const models = pool.map(id => ({ id, model: actors[id].model, maxCostMicros: actors[id].costMicros }));
  for (const gate of development ? ['factory'] : ['goal', 'preserve']) {
    const keys = gate === 'goal' ? groups.goal : [...groups.goal, ...groups.preserve];
    const result = await runEditUnionWorkflow({
      task, originals: [{ path: file, content: programs[base] }],
      expectedDigests: { [file]: data.expected[base].utilSha256 }, models,
      budgetMicros: models.reduce((sum, row) => sum + row.maxCostMicros, 0),
      tryCandidatePairsWithoutBase: true, maxVerifications: 8,
      invoke: async ({ id, maxCostMicros }) => ({
        costMicros: maxCostMicros, edits: changes.get(id).length ? changes.get(id) : null,
      }),
      verify: async ({ files }) => {
        const { mappings, factories } = measure(files[0].content);
        return keys.every(key => mappings[key] === 'pass') && (gate !== 'factory' || factories['zero/ordinary/single']);
      },
    });
    const content = result.files?.[0].content;
    policies[id + '/' + gate] = { contributors: result.contributors, checks: result.checks,
      selected: content ? sha(content) : null, fallbackOrSelected: sha(content ?? programs.direct),
      poolCostMicros: result.costMicros };
  }
}
assert.deepEqual(policies, data.policies);
console.log(JSON.stringify(policies));
