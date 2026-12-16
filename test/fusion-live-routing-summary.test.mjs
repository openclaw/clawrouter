import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeLiveRouting} from '../scripts/fusion-live-routing-summary.mjs';
const design = {taskIds: ['a', 'b', 'c'], repeats: [1, 2, 3]};
const fixture = () => design.taskIds.flatMap(task => design.repeats.flatMap(repeat =>
  ['direct-strong', 'cascade', 'routed'].map(arm => ({task, repeat, arm, passed: true,
    costMicros: arm === 'direct-strong' ? 100 : arm === 'cascade' ? 30 : 70,
    normalizedMicros: arm === 'direct-strong' ? 100 : arm === 'cascade' ? 30 : 70,
    elapsedMs: arm === 'cascade' ? 140 : 100}))));
test('compares a complete independently measured three-arm grid', () => {
  const result = summarizeLiveRouting(fixture(), design);
  assert.equal(result.routedGain, true);
  assert.equal(result.productionQualified, false);
  assert.equal(result.arms.routed.samples, 9);
  assert.equal(result.arms.routed.costMicros, 630);
  assert.equal(result.arms.routed.medianMs, 100);
  for (const mixture of result.mixtures) {
    assert.equal(mixture.status, 'matched');
    assert.equal(mixture.controlProbability, 4 / 7);
    assert.equal(mixture.expectedPassed, 9);
    assert.ok(Math.abs(mixture.expectedElapsedMs - 1054.2857142857142) < 1e-9);
  }
});
test('quality and both cost bases are required for the gain gate', () => {
  for (const change of [row => {row.passed = false;}, row => {row.costMicros = 300;}, row => {row.normalizedMicros = 300;}]) {
    const rows = fixture();
    change(rows.find(row => row.arm === 'routed'));
    assert.equal(summarizeLiveRouting(rows, design).routedGain, false);
  }
});
test('aggregate speed cannot conceal a task-level regression', () => {
  const rows = fixture();
  for (const row of rows) if (row.arm === 'routed') row.elapsedMs = row.task === 'a' ? 140 : 80;
  const result = summarizeLiveRouting(rows, design);
  assert.equal(result.ratios.routed.totalTimeRatio, 1);
  assert.equal(result.routedGain, false);
});
test('reports unmatched mixture costs explicitly', () => {
  const rows = fixture();
  for (const row of rows) if (row.arm === 'routed') row.costMicros = 110;
  assert.equal(summarizeLiveRouting(rows, design).mixtures[0].status, 'outside-mixture-range');
  for (const row of rows) if (row.arm === 'cascade') row.costMicros = 100;
  assert.equal(summarizeLiveRouting(rows, design).mixtures[0].status, 'equal-arm-costs');
});
test('rejects incomplete or duplicate cells and invalid designs', () => {
  const rows = fixture(); rows[0] = {...rows[1]};
  assert.throws(() => summarizeLiveRouting(rows, design));
  assert.throws(() => summarizeLiveRouting(fixture().slice(1), design));
  for (const bad of [{}, {...design, taskIds: ['a', 'a']}, {...design, repeats: [1, 1]}, {...design, repeats: [0]}]) {
    assert.throws(() => summarizeLiveRouting(fixture(), bad));
  }
});
test('rejects invalid metrics, verdicts, and overflow', () => {
  for (const [key, value] of [['costMicros', -1], ['normalizedMicros', 0.5], ['elapsedMs', Infinity], ['elapsedMs', 0], ['passed', null], ['repeat', 4]]) {
    const rows = fixture(); rows[0][key] = value;
    assert.throws(() => summarizeLiveRouting(rows, design));
  }
  const rows = fixture(); for (const row of rows) row.costMicros = Number.MAX_SAFE_INTEGER;
  assert.throws(() => summarizeLiveRouting(rows, design));
});
test('uses the lower median for even sample counts', () => {
  const rows = fixture().filter(row => row.repeat !== 3);
  for (const row of rows) row.elapsedMs = row.repeat === 1 ? 10 : 30;
  const result = summarizeLiveRouting(rows, {...design, repeats: [1, 2]});
  assert.equal(result.arms.routed.medianMs, 10);
  assert.equal(result.perTask.a.arms.routed.medianMs, 10);
});
