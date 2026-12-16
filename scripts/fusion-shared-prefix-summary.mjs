import assert from 'node:assert/strict';
import {summarizePairedEfficiency} from './fusion-paired-efficiency-summary.mjs';

export function summarizeSharedPrefixEvidence(records, comparisons, {taskIds, repeats} = {}) {
  assert.ok(Array.isArray(taskIds) && taskIds.length > 0 && new Set(taskIds).size === taskIds.length, 'invalid_shared_tasks');
  assert.ok(Array.isArray(repeats) && repeats.length > 0 && new Set(repeats).size === repeats.length, 'invalid_shared_repeats');
  const count = taskIds.length * repeats.length;
  assert.equal(records.length, count * 4, 'incomplete_shared_outcomes');
  assert.equal(comparisons.length, count, 'incomplete_shared_comparisons');
  const identity = row => JSON.stringify([row.task, row.repeat]);
  const expected = new Set(taskIds.flatMap(task => repeats.map(repeat => identity({task, repeat}))));
  const seen = new Set();
  for (const comparison of comparisons) {
    const key = identity(comparison);
    assert.ok(expected.has(key) && !seen.has(key), 'duplicate_or_unknown_shared_comparison');
    seen.add(key);
    const rows = records.filter(row => identity(row) === key);
    assert.deepEqual(rows.map(row => row.arm).sort(), ['cheap-only', 'direct-strong', 'repair-first', 'strong-fallback']);
    for (const row of rows) {
      assert.equal(typeof row.passed, 'boolean', 'invalid_shared_verdict');
      assert.equal(typeof row.publicPassed, 'boolean', 'invalid_shared_public_verdict');
      assert.ok(!row.passed || row.publicPassed, 'passed_failed_public_check');
    }
    const calls = comparison.physicalCalls;
    assert.ok(Array.isArray(calls) && calls.length >= 1 && calls.length <= 4, 'invalid_shared_calls');
    assert.equal(new Set(calls.map(call => JSON.stringify([call.branch, call.stage]))).size, calls.length, 'duplicate_shared_call');
    for (const call of calls) {
      assert.ok(call.branch === 'prefix' && call.stage === 'draft'
        || call.branch === 'repair-first' && ['draft-repair', 'strong-fallback'].includes(call.stage)
        || call.branch === 'strong-fallback' && call.stage === 'strong-fallback', 'invalid_shared_call_stage');
      assert.ok(Number.isSafeInteger(call.costMicros) && call.costMicros >= 0, 'invalid_shared_call_cost');
    }
    const physicalCost = calls.reduce((sum, call) => sum + call.costMicros, 0);
    assert.ok(Number.isSafeInteger(physicalCost), 'invalid_shared_total_cost');
    assert.equal(comparison.physicalCostMicros, physicalCost, 'changed_shared_total_cost');
    if (comparison.prefixPassed) assert.equal(calls.length, 1, 'unexpected_shared_tail');
    const cheap = rows.find(row => row.arm === 'cheap-only');
    assert.ok(Number.isFinite(comparison.prefixElapsedMs) && comparison.prefixElapsedMs > 0, 'invalid_shared_prefix_time');
    assert.equal(cheap.elapsedMs, comparison.prefixElapsedMs, 'changed_shared_prefix_time');
    for (const arm of ['repair-first', 'strong-fallback']) {
      const tail = calls.filter(call => call.branch === arm), branch = comparison.branches[arm];
      const row = rows.find(row => row.arm === arm);
      assert.equal(branch.lastStage, tail.at(-1)?.stage ?? 'draft', 'changed_shared_final_stage');
      assert.ok(Number.isFinite(branch.tailElapsedMs) && branch.tailElapsedMs >= 0, 'invalid_shared_tail_time');
      const elapsedMs = comparison.prefixElapsedMs + branch.tailElapsedMs;
      assert.ok(Number.isFinite(elapsedMs), 'invalid_shared_total_time');
      assert.equal(branch.attributedElapsedMs, elapsedMs, 'changed_shared_attributed_time');
      assert.equal(row.elapsedMs, elapsedMs, 'changed_shared_outcome_time');
      if (!tail.length) {
        assert.equal(comparison.prefixPassed, true, 'missing_shared_fallback');
        assert.equal(branch.tailElapsedMs, 0, 'unexpected_shared_tail_time');
        assert.equal(row.publicPassed, cheap.publicPassed, 'changed_reused_public_verdict');
        assert.equal(row.passed, cheap.passed, 'changed_reused_full_verdict');
      }
    }
    const prefixCalls = comparison.physicalCalls.filter(call => call.branch === 'prefix');
    assert.equal(prefixCalls.length, 1, 'invalid_shared_prefix_count');
    assert.equal(prefixCalls[0].stage, 'draft', 'invalid_shared_prefix_stage');
    for (const row of rows.filter(row => row.arm !== 'direct-strong')) {
      const cost = calls.filter(call => call.branch === 'prefix' || call.branch === row.arm).reduce((sum, call) => sum + call.costMicros, 0);
      assert.equal(row.costMicros, cost, 'changed_shared_attributed_cost');
    }
    assert.equal(rows.find(row => row.arm === 'cheap-only').publicPassed, comparison.prefixPassed, 'changed_shared_verdict');
  }
  const controls = {};
  for (const control of ['strong-fallback', 'direct-strong']) {
    const subset = records.filter(row => row.arm === 'repair-first' || row.arm === control).map(row => ({...row, caseId: row.task}));
    controls[control] = summarizePairedEfficiency(subset, {taskIds, repeats, candidate: 'repair-first', control,
      maximumCostRatio: control === 'strong-fallback' ? 1 : 0.8, maximumElapsedRatio: 1.1});
  }
  const candidate = records.filter(row => row.arm === 'repair-first');
  const repairAttempts = comparisons.reduce((n, comparison) => n + comparison.physicalCalls.filter(call => call.branch === 'repair-first' && call.stage === 'draft-repair').length, 0);
  const successfulRepairs = comparisons.filter(comparison => comparison.branches['repair-first'].lastStage === 'draft-repair'
    && candidate.find(row => identity(row) === identity(comparison)).passed).length;
  const cheapWins = candidate.filter(row => row.passed && !records.find(cheap => identity(cheap) === identity(row) && cheap.arm === 'cheap-only').passed).length;
  const efficient = Object.values(controls).every(control => control.aggregate.cost.costRatio <= control.maximumCostRatio
    && control.aggregate.cost.normalizedCostRatio <= control.maximumCostRatio && control.aggregate.latencyGate
    && control.perTask.every(task => task.cost.costRatio <= 1 && task.cost.normalizedCostRatio <= 1 && task.latencyGate));
  return {controls, repairAttempts, successfulRepairs, cheapWins,
    gate: candidate.every(row => row.passed) && repairAttempts >= 2 && successfulRepairs >= 1 && cheapWins >= 1 && efficient,
    productionQualified: false};
}
