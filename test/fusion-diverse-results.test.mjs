import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read = path => readFileSync(new URL(path, import.meta.url));
const result = JSON.parse(read('../docs/fusion-diverse-cascade-results.json'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
test('public replay matches the frozen quality, cost and latency gates', () => {
  const summary = summarizePairedEfficiency(result.records, result.design);
  assert.equal(summary.localEfficiencyGain, result.frozenSummary.viablePanelGate);
  assert.equal(summary.qualifiedProductionGain, false);
  const comparisons = [[summary.aggregate, result.frozenSummary.overall], ...summary.perTask.map(row => [row, result.frozenSummary.perTask[row.caseId]])];
  for (const [actual, expected] of comparisons) {
    assert.equal(actual.cost.allPairedPass, expected.allPairedPass);
    assert.equal(actual.cost.costRatio, expected.costRatio);
    assert.equal(actual.cost.normalizedCostRatio, expected.normalizedCostRatio);
    assert.equal(actual.timing.elapsedRatio, expected.wallRatio);
    assert.equal(actual.timing.medianElapsedRatio, expected.medianWallRatio);
    assert.equal(actual.latencyGate, expected.latencyGate);
    assert.equal(actual.cost.localCostGain, expected.costGate);
  }
  assert.equal(summary.perTask.find(row => row.caseId === 'ordered-map').efficiencyGate, true);
  assert.equal(summary.localEfficiencyGain, false);
});
test('all candidate and reference patches retain their declared bytes', () => {
  for (const artifact of result.artifacts) {
    if (artifact.patch) assert.equal(hash(read('../docs/' + artifact.patch)), artifact.patchSha256);
  }
  for (const task of result.qualification) {
    assert.equal(hash(read('../docs/' + task.referencePatch)), task.referencePatchSha256);
    assert.ok(task.licenses.every(path => read('../docs/' + path).length > 0));
  }
});
test('cost accounting includes rejected drafts and exposure remains explicit', () => {
  assert.equal(result.artifacts.length, result.newModelCalls);
  assert.equal(result.artifacts.reduce((sum, row) => sum + row.costMicros, 0), result.newCostMicros);
  assert.equal(result.records.reduce((sum, row) => sum + row.costMicros, 0), result.newCostMicros);
  assert.equal(result.artifacts.filter(row => row.visibleChecks.some(check => !check.passed)).length, 2);
  assert.deepEqual(result.qualification.map(row => [row.task, row.exposure]), [['humanize', 'exposed'], ['ordered-map', 'recorded-input-excluded']]);
  assert.deepEqual(result.qualification.find(row => row.task === 'ordered-map').scope.knownSkips, ['TestConformance']);
});
