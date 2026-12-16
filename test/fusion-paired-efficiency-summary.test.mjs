import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const design = {taskIds: ['codec', 'map'], repeats: [1, 2, 3]};
const rows = () => design.taskIds.flatMap(caseId => design.repeats.flatMap(repeat => [
  {caseId, repeat, arm: 'cascade', publicPassed: true, passed: true, costMicros: 3, normalizedMicros: 4, elapsedMs: 90},
  {caseId, repeat, arm: 'direct-strong', publicPassed: true, passed: true, costMicros: 10, normalizedMicros: 10, elapsedMs: 100},
]));
test('complete paired results require cost and latency for every task', () => {
  const result = summarizePairedEfficiency(rows(), design);
  assert.equal(result.localEfficiencyGain, true);
  assert.equal(result.aggregate.cost.uniqueTasks, 2);
  assert.equal(result.aggregate.cost.pairedSamples, 6);
  assert.equal(result.aggregate.timing.elapsedRatio, 0.9);
  assert.equal(result.qualifiedProductionGain, false);
});
test('pooling cannot hide a slow task', () => {
  const records = rows();
  for (const row of records.filter(row => row.arm === 'cascade')) row.elapsedMs = row.caseId === 'map' ? 150 : 20;
  const result = summarizePairedEfficiency(records, design);
  assert.equal(result.aggregate.efficiencyGate, true);
  assert.equal(result.perTask[1].latencyGate, false);
  assert.equal(result.localEfficiencyGain, false);
});
test('total and median latency gates are independently required', () => {
  const records = rows();
  for (const row of records.filter(row => row.arm === 'cascade')) row.elapsedMs = row.repeat === 3 ? 1 : 120;
  const result = summarizePairedEfficiency(records, design);
  assert.ok(result.aggregate.timing.elapsedRatio < 1.1);
  assert.equal(result.aggregate.timing.medianElapsedRatio, 1.2);
  assert.equal(result.localEfficiencyGain, false);
});
test('failures and normalized cost still count', () => {
  const records = rows();
  records[0].passed = false;
  let result = summarizePairedEfficiency(records, design);
  assert.equal(result.aggregate.cost.arms.cascade.costMicros, 18);
  assert.equal(result.localEfficiencyGain, false);
  records[0].passed = true;
  for (const row of records.filter(row => row.arm === 'cascade')) row.normalizedMicros = 9;
  result = summarizePairedEfficiency(records, design);
  assert.equal(result.aggregate.latencyGate, true);
  assert.equal(result.localEfficiencyGain, false);
});
test('missing pairs, duplicate identities and invalid timing are rejected', () => {
  assert.throws(() => summarizePairedEfficiency(rows().slice(1), design));
  const duplicate = rows(); duplicate[0] = duplicate[2];
  assert.throws(() => summarizePairedEfficiency(duplicate, design));
  for (const elapsedMs of [0, -1, NaN, Infinity, '90']) {
    const invalid = rows(); invalid[0].elapsedMs = elapsedMs;
    assert.throws(() => summarizePairedEfficiency(invalid, design));
  }
  const overflow = rows(); for (const row of overflow) row.elapsedMs = Number.MAX_VALUE;
  assert.throws(() => summarizePairedEfficiency(overflow, design));
});
test('latency ceiling is explicit and bounded', () => {
  for (const maximumElapsedRatio of [0, -1, Infinity, 2.01]) {
    assert.throws(() => summarizePairedEfficiency(rows(), {...design, maximumElapsedRatio}));
  }
  assert.equal(summarizePairedEfficiency(rows(), {...design, maximumElapsedRatio: 0.8}).localEfficiencyGain, false);
});
