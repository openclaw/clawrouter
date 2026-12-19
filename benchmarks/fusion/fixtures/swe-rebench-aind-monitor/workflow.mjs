import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { anchoredSourceLines, applyAnchoredEdits } from '../../../../scripts/fusion-anchored-edits.mjs';
import { runEditUnionWorkflow } from '../../../../scripts/fusion-edit-union-workflow.mjs';

const [repo, reference, artifacts, python] = process.argv.slice(2);
const fixture = JSON.parse(readFileSync(new URL('./case.json', import.meta.url)));
const { file, groups, actors, expected } = fixture;
const target = join(repo, file);
const original = readFileSync(target, 'utf8');
const task = { editPaths: [file] };
const originals = [{ path: file, content: original }];
const digests = { [file]: fixture.parentSha256 };
const lines = anchoredSourceLines(original);
const edits = Object.fromEntries(Object.entries(actors).map(([id, actor]) => [id,
  actor.edits.map(({ start, end, replace }) => {
    const search = lines.slice(start - 1, end).join('');
    if (replace && search.endsWith('\n') && !replace.endsWith('\n')) replace += '\n';
    return { path: file, startLine: start, search, replace };
  }),
]));
const programs = new Map();
const observed = new Map();
const sha256 = source => createHash('sha256').update(source).digest('hex');
let members = null;
function observe(source) {
  const sha = sha256(source);
  if (!observed.has(sha)) {
    writeFileSync(target, source);
    writeFileSync(join(artifacts, sha), source);
    const output = execFileSync(python, ['-I', '-B', join(import.meta.dirname, 'observe.py'),
      repo, JSON.stringify(members)], { encoding: 'utf8', timeout: 45000 });
    observed.set(sha, JSON.parse(output));
  }
  return observed.get(sha);
}
programs.set('parent', original);
const parent = observe(original);
members = parent.members;
assert.deepEqual(members, ['brightness', 'contrast']);
const explicitNulls = members.flatMap(field => ['zero', 'interior', 'maximum'].map(value => field + '/' + value + '/null'));
for (const [id, changes] of Object.entries(edits)) {
  programs.set(id, changes.length ? applyAnchoredEdits(task, originals, digests, changes)[0].content : original);
}
for (const family of ['astra', 'deepseek']) {
  const changes = [...edits.neutral_astra, ...edits['sibling_' + family]];
  programs.set('join_' + family, applyAnchoredEdits(task, originals, digests, changes)[0].content);
}
const reportedUnits = Object.keys(parent.cases).filter(key => {
  const [field, , unit] = key.split('/');
  return field === 'brightness' && unit !== 'absent';
});
assert.equal(reportedUnits.length, 24);
const scenarios = {
  initial: { ids: ['direct', 'independent', 'units', 'imports'], checks: groups.public },
  same_family: { ids: ['neutral_astra', 'sibling_astra'] },
  cross_family: { ids: ['neutral_astra', 'sibling_deepseek'] },
  whole: { ids: ['whole_astra', 'whole_deepseek'] },
  reported_only: { ids: ['whole_astra', 'whole_deepseek'], checks: groups.public },
  reported_preserve: { ids: ['whole_astra', 'whole_deepseek'], checks: groups.public, preserve: reportedUnits },
  whole_preserve: { ids: ['whole_astra', 'whole_deepseek'], preserve: explicitNulls },
};
const policies = {};
for (const [name, { ids, checks = [...groups.public, ...groups.adjacent], preserve = [] }] of Object.entries(scenarios)) {
  const models = ids.map(id => ({ id, model: actors[id].model, maxCostMicros: actors[id].costMicros }));
  const result = await runEditUnionWorkflow({
    task, originals, expectedDigests: digests, models,
    budgetMicros: models.reduce((sum, row) => sum + row.maxCostMicros, 0),
    tryCandidatePairsWithoutBase: true, maxVerifications: 18,
    invoke: async ({ id, maxCostMicros }) => ({ edits: edits[id].length ? edits[id] : null, costMicros: maxCostMicros }),
    verify: async ({ files }) => {
      const { consumers, cases } = observe(files[0].content);
      return checks.every(key => consumers[key].passed) && preserve.every(key => {
        assert.ok(Object.hasOwn(cases, key) && Object.hasOwn(parent.cases, key));
        return isDeepStrictEqual(cases[key], parent.cases[key]);
      });
    },
  });
  policies[name] = { base: result.baseId, contributors: result.contributors, checks: result.checks,
    costMicros: result.costMicros, selected: result.files ? sha256(result.files[0].content) : null };
  if (result.files) programs.set(name, result.files[0].content);
}
// Each roster has the same three patches and only one verification left after checking the workers.
const roster = ['neutral_astra', 'sibling_astra', 'sibling_deepseek'];
const pairOrders = { input: 0, 'public-coverage': 0 };
for (const first of roster) {
  for (const second of roster.filter(id => id !== first)) {
    const third = roster.find(id => id !== first && id !== second);
    const models = [first, second, third].map(id => ({ id, model: actors[id].model, maxCostMicros: actors[id].costMicros }));
    for (const candidatePairOrder of Object.keys(pairOrders)) {
      const result = await runEditUnionWorkflow({
        task, originals, expectedDigests: digests, models,
        budgetMicros: models.reduce((total, row) => total + row.maxCostMicros, 0),
        maxVerifications: 4, tryCandidatePairsWithoutBase: true, candidatePairOrder,
        invoke: ({ id, maxCostMicros }) => ({ edits: edits[id], costMicros: maxCostMicros }),
        verify: ({ files }) => {
          const { consumers } = observe(files[0].content);
          const outcomes = Object.fromEntries([...groups.public, ...groups.adjacent].map(key => [key, consumers[key].passed]));
          return candidatePairOrder === 'input' ? Object.values(outcomes).every(Boolean) : outcomes;
        },
      });
      assert.equal(result.checks, 4);
      assert.equal(result.costMicros, 17513);
      if (result.files) {
        assert.equal(sha256(result.files[0].content), expected.join_astra.sha256);
        pairOrders[candidatePairOrder]++;
      }
    }
  }
}
assert.deepEqual(pairOrders, { input: 3, 'public-coverage': 6 });
// Reference behavior is available only to the scorer.
const referenceSource = readFileSync(reference, 'utf8');
programs.set('reference', referenceSource);
const oracle = observe(referenceSource).cases;
assert.equal(Object.keys(oracle).length, 60);
const scores = {};
for (const [id, source] of programs) {
  const { consumers, cases } = observe(source);
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(oracle).sort());
  const counts = Object.fromEntries(Object.entries(groups).map(([group, keys]) =>
    [group, keys.filter(key => consumers[key].passed).length]));
  const matrixAgreement = Object.keys(cases).filter(key => isDeepStrictEqual(cases[key], oracle[key])).length;
  const score = { sha256: sha256(source), ...counts, matrixAgreement };
  if (expected[id]) {
    const { release, ...frozen } = expected[id];
    assert.deepEqual(score, frozen, id);
  }
  scores[id] = score;
}
assert.ok(Object.keys(expected).every(name => programs.has(name)));
assert.deepEqual(policies, fixture.policies);
const contrastKeys = Object.keys(oracle).filter(key => key.startsWith('contrast/'));
assert.equal(contrastKeys.length, 30);
const contrastAgreement = {};
for (const id of ['reported_only', 'reported_preserve']) {
  const cases = observe(programs.get(id)).cases;
  contrastAgreement[id] = contrastKeys.filter(key => isDeepStrictEqual(cases[key], oracle[key])).length;
}
assert.deepEqual(contrastAgreement, fixture.contrastAgreement);
console.log(JSON.stringify({ programs: scores, policies, contrastAgreement, pairOrders }));
