import assert from 'node:assert/strict';

const metrics = ['costMicros', 'normalizedMicros'];
const sum = values => {
  const total = values.reduce((a, b) => a + b, 0);
  assert.ok(Number.isSafeInteger(total), 'cost_sum_overflow');
  return total;
};

// An optimistic rejection test on existing paired observations, not a policy
// score. Each source group must use one mode across all its repetitions.
export function policyCostBound(rows, groups, { baselineMode = 'strong', maxCostBasisPoints = 9000 } = {}) {
  assert.ok(Array.isArray(rows) && rows.length > 0, 'missing_rows');
  assert.ok(Array.isArray(groups) && groups.length > 0, 'missing_groups');
  assert.ok(typeof baselineMode === 'string' && baselineMode.length > 0, 'invalid_baseline');
  assert.ok(Number.isSafeInteger(maxCostBasisPoints) && maxCostBasisPoints >= 0 && maxCostBasisPoints <= 10000,
    'invalid_cost_limit');
  const byTask = new Map();
  for (const row of rows) {
    assert.ok(typeof row.id === 'string' && row.id.length > 0 && typeof row.mode === 'string' && row.mode.length > 0, 'invalid_identity');
    assert.equal(typeof row.fullPassed, 'boolean', 'invalid_outcome');
    for (const metric of metrics) assert.ok(Number.isSafeInteger(row[metric]) && row[metric] >= 0, 'invalid_cost');
    const modes = byTask.get(row.id) ?? new Map();
    assert.ok(!modes.has(row.mode), 'duplicate_observation');
    modes.set(row.mode, row); byTask.set(row.id, modes);
  }
  const assigned = new Set();
  const eligible = groups.map(group => {
    assert.ok(Array.isArray(group.taskIds) && group.taskIds.length > 0, 'missing_group_tasks');
    assert.ok(Array.isArray(group.allowedModes) && group.allowedModes.length > 0, 'missing_group_modes');
    assert.equal(new Set(group.allowedModes).size, group.allowedModes.length, 'duplicate_group_mode');
    for (const id of group.taskIds) {
      assert.ok(!assigned.has(id), 'overlapping_groups'); assigned.add(id);
      assert.ok(byTask.get(id)?.has(baselineMode), 'missing_baseline');
      for (const mode of group.allowedModes) assert.ok(byTask.get(id).has(mode), 'missing_paired_observation');
    }
    return group.allowedModes.filter(mode => group.taskIds.every(id =>
      !byTask.get(id).get(baselineMode).fullPassed || byTask.get(id).get(mode).fullPassed))
      .map(mode => Object.fromEntries(metrics.map(metric => [metric,
        sum(group.taskIds.map(id => byTask.get(id).get(mode)[metric]))])));
  });
  assert.equal(assigned.size, byTask.size, 'ungrouped_observations');
  const baseline = Object.fromEntries(metrics.map(metric => [metric,
    sum([...byTask.values()].map(modes => modes.get(baselineMode)[metric]))]));
  const preservesSuccesses = eligible.every(options => options.length > 0);
  // Minimize each metric separately. The two minima may require incompatible
  // modes, so clearing this bound never establishes a feasible policy.
  const lowerBound = preservesSuccesses ? Object.fromEntries(metrics.map(metric => [metric,
    sum(eligible.map(options => Math.min(...options.map(option => option[metric]))))])) : null;
  const costPossible = lowerBound !== null && metrics.every(metric =>
    BigInt(lowerBound[metric]) * 10000n <= BigInt(baseline[metric]) * BigInt(maxCostBasisPoints));
  return { baseline, lowerBound, maxCostBasisPoints, preservesSuccesses,
    rejected: !costPossible, reason: !preservesSuccesses ? 'lost_baseline_success'
      : costPossible ? 'requires_prospective_validation' : 'insufficient_cost_savings',
    qualifies: false };
}
