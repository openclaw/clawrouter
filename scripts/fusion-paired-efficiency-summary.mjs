import assert from 'node:assert/strict';
import {summarizePairedCostReplications} from './fusion-repeatability-summary.mjs';

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : sorted[middle - 1] / 2 + sorted[middle] / 2;
};

export function summarizePairedEfficiency(records, {
  taskIds, repeats, candidate = 'cascade', control = 'direct-strong',
  maximumCostRatio = 0.8, maximumElapsedRatio = 1.1,
} = {}) {
  assert.ok(Number.isFinite(maximumElapsedRatio) && maximumElapsedRatio > 0
    && maximumElapsedRatio <= 2, 'invalid_elapsed_ratio');
  const design = {taskIds, repeats, candidate, control, maximumCostRatio};
  const aggregateCost = summarizePairedCostReplications(records, design);
  for (const row of records) {
    assert.ok(Number.isFinite(row.elapsedMs) && row.elapsedMs > 0, 'invalid_elapsed_time');
  }
  const summarize = (subset, cost) => {
    const arms = Object.fromEntries([candidate, control].map(arm => {
      const values = subset.filter(row => row.arm === arm).map(row => row.elapsedMs);
      const elapsedMs = values.reduce((sum, value) => sum + value, 0);
      assert.ok(Number.isFinite(elapsedMs), 'elapsed_sum_overflow');
      return [arm, {elapsedMs, medianElapsedMs: median(values)}];
    }));
    const elapsedRatio = arms[candidate].elapsedMs / arms[control].elapsedMs;
    const medianElapsedRatio = arms[candidate].medianElapsedMs / arms[control].medianElapsedMs;
    const latencyGate = elapsedRatio <= maximumElapsedRatio && medianElapsedRatio <= maximumElapsedRatio;
    return {cost, timing: {arms, elapsedRatio, medianElapsedRatio}, latencyGate,
      efficiencyGate: cost.localCostGain && latencyGate};
  };
  const aggregate = summarize(records, aggregateCost);
  const perTask = taskIds.map(caseId => {
    const subset = records.filter(row => row.caseId === caseId);
    const cost = summarizePairedCostReplications(subset, {...design, taskIds: [caseId]});
    return {caseId, ...summarize(subset, cost)};
  });
  return {aggregate, perTask, maximumCostRatio, maximumElapsedRatio,
    localEfficiencyGain: aggregate.efficiencyGate && perTask.every(task => task.efficiencyGate),
    qualifiedProductionGain: false};
}
