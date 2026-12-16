import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read = name => readFileSync(new URL('../docs/' + name, import.meta.url));
const data = JSON.parse(read('fusion-same-model-results.json'));
const hash = value => createHash('sha256').update(value).digest('hex');
test('controls enumerate all within-model pairs and retain original mixed pairs', () => {
  assert.equal(data.candidates.length, 8);
  assert.equal(data.pools.length, 16);
  const seen = new Set();
  for (const pool of data.pools) {
    assert.equal(pool.members.length, 2); assert.equal(new Set(pool.members).size, 2);
    const key = [...pool.members].sort().join('/'); assert.ok(!seen.has(key)); seen.add(key);
    const candidates = pool.members.map(id => data.candidates.find(c => c.id === id)); assert.ok(candidates.every(Boolean));
    assert.equal(pool.costMicros, candidates.reduce((sum, c) => sum + c.costMicros, 0));
    assert.equal(pool.normalizedMicros, candidates.reduce((sum, c) => sum + c.normalizedMicros, 0));
    if (pool.role === 'mixed') assert.deepEqual(candidates.map(c => c.role), ['cheap', 'strong']);
    else assert.ok(candidates.every(c => c.role === pool.role));
  }
  for (const candidate of data.candidates) assert.equal(data.pools.filter(p => p.members.includes(candidate.id)).length, 4);
  assert.deepEqual(Object.fromEntries(Object.entries(data.summary).map(([k, v]) => [k, [v.passed, v.pools]])), {cheap: [0, 6], strong: [0, 6], mixed: [4, 4]});
});
test('candidate-level outcomes explain public-base and overlap limitations', () => {
  for (const c of data.candidates) {assert.equal(c.publicPassed, c.role === 'cheap'); assert.equal(c.fullPassed, false);}
  for (const p of data.pools) {
    if (p.role === 'cheap') {assert.equal(p.passed, false); assert.equal(p.contributors.length, 1); assert.ok(p.decisions.length > 0 && p.decisions.every(d => d.status === 'overlap'));}
    if (p.role === 'strong') {assert.equal(p.baseId, null); assert.equal(p.passed, false);}
    if (p.role === 'mixed') {assert.equal(p.passed, true); assert.equal(p.contributors.length, 2); assert.equal(p.decisions.filter(d => d.status === 'accepted').length, 1);}
  }
});
test('costs remain attributed to shared historical calls, not new spending', () => {
  assert.equal(data.newModelCalls, 0); assert.equal(data.newNativeRuns, 0); assert.equal(data.newCostMicros, 0);
  assert.equal(data.priorPhysicalCalls, 8); assert.equal(data.sharedCandidatePool, true); assert.equal(data.heldOutEligible, false); assert.equal(data.productionQualified, false);
  assert.equal(data.candidates.reduce((s, c) => s + c.costMicros, 0), data.priorPhysicalCostMicros);
  assert.equal(data.pools.reduce((s, c) => s + c.costMicros, 0), 4 * data.priorPhysicalCostMicros);
  assert.equal(data.pools.reduce((s, c) => s + c.normalizedMicros, 0), 4 * data.priorPhysicalNormalizedMicros);
  for (const [role, summary] of Object.entries(data.summary)) {
    const pools = data.pools.filter(p => p.role === role); assert.equal(pools.length, summary.pools);
    for (const key of ['costMicros', 'normalizedMicros']) assert.equal(pools.reduce((s, p) => s + p[key], 0), summary[key]);
  }
});
test('patches and historical evidence retain their pinned hashes', () => {
  assert.equal(hash(read(data.historicalReport.file)), data.historicalReport.sha256);
  for (const artifact of [...data.candidates, ...data.pools.filter(p => p.patch)]) assert.equal(hash(read(artifact.patch)), artifact.patchSha256);
  assert.equal(data.operator.revision, '81f733c7ca1328db3fdb197c33e6d62f767e21f3'); assert.equal(data.operator.files.length, 4);
  for (const file of data.operator.files) assert.match(file.sha256, /^[a-f0-9]{64}$/);
  const old = JSON.parse(read(data.historicalReport.file)).cases.find(c => c.id === 'toml-development-replication');
  assert.equal(old.policies['edit-union'].passed, data.summary.mixed.passed);
  assert.equal(old.actualCostMicros, data.priorPhysicalCostMicros);
});
