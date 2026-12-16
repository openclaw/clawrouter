import assert from 'node:assert/strict';

const arms = ['direct-strong', 'cascade', 'routed'];
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
};

function totals(rows) {
  const result = {
    samples: rows.length,
    passed: rows.filter(row => row.passed).length,
    costMicros: rows.reduce((sum, row) => sum + row.costMicros, 0),
    normalizedMicros: rows.reduce((sum, row) => sum + row.normalizedMicros, 0),
    elapsedMs: rows.reduce((sum, row) => sum + row.elapsedMs, 0),
    medianMs: median(rows.map(row => row.elapsedMs)),
  };
  assert.ok(Number.isSafeInteger(result.costMicros) && Number.isSafeInteger(result.normalizedMicros), 'cost_sum_overflow');
  assert.ok(Number.isFinite(result.elapsedMs), 'elapsed_sum_overflow');
  return result;
}

function aggregate(rows) {
  return Object.fromEntries(arms.map(arm => [arm, totals(rows.filter(row => row.arm === arm))]));
}

function ratios(values) {
  const strong = values['direct-strong'];
  assert.ok(strong.costMicros > 0 && strong.normalizedMicros > 0, 'zero_control_cost');
  return Object.fromEntries(['cascade', 'routed'].map(arm => [arm, {
    costRatio: values[arm].costMicros / strong.costMicros,
    normalizedCostRatio: values[arm].normalizedMicros / strong.normalizedMicros,
    totalTimeRatio: values[arm].elapsedMs / strong.elapsedMs,
    medianTimeRatio: values[arm].medianMs / strong.medianMs,
  }]));
}

export function summarizeLiveRouting(rows, {taskIds, repeats} = {}) {
  for (const ids of [taskIds, repeats]) {
    assert.ok(Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length, 'invalid_design');
  }
  assert.ok(taskIds.every(id => typeof id === 'string' && id.length > 0), 'invalid_tasks');
  assert.ok(repeats.every(value => Number.isSafeInteger(value) && value > 0), 'invalid_repeats');
  assert.ok(Array.isArray(rows) && rows.length === taskIds.length * repeats.length * arms.length, 'incomplete_grid');
  const cells = new Set();
  for (const row of rows) {
    assert.ok(taskIds.includes(row.task) && repeats.includes(row.repeat) && arms.includes(row.arm), 'unknown_cell');
    const cell = JSON.stringify([row.task, row.repeat, row.arm]);
    assert.ok(!cells.has(cell), 'duplicate_cell');
    cells.add(cell);
    assert.ok(Number.isSafeInteger(row.costMicros) && row.costMicros >= 0
      && Number.isSafeInteger(row.normalizedMicros) && row.normalizedMicros >= 0, 'invalid_cost');
    assert.ok(Number.isFinite(row.elapsedMs) && row.elapsedMs > 0, 'invalid_elapsed');
    assert.equal(typeof row.passed, 'boolean', 'invalid_verdict');
  }
  const values = aggregate(rows), comparisons = ratios(values);
  const perTask = Object.fromEntries(taskIds.map(task => {
    const values = aggregate(rows.filter(row => row.task === task));
    return [task, {arms: values, ratios: ratios(values)}];
  }));
  const allPassed = rows.every(row => row.passed), routed = comparisons.routed;
  const routedGain = allPassed && routed.costRatio <= 0.8 && routed.normalizedCostRatio <= 0.8
    && routed.totalTimeRatio <= 1.1 && routed.medianTimeRatio <= 1.1
    && Object.values(perTask).every(task => task.ratios.routed.totalTimeRatio <= 1.1
      && task.ratios.routed.medianTimeRatio <= 1.1);
  const mixtures = ['costMicros', 'normalizedMicros'].map(basis => {
    const low = values.cascade[basis], high = values['direct-strong'][basis], target = values.routed[basis];
    if (low === high) return {basis, status: 'equal-arm-costs'};
    const probability = (target - low) / (high - low);
    if (probability < 0 || probability > 1) return {basis, status: 'outside-mixture-range'};
    const expectedPassed = (1 - probability) * values.cascade.passed + probability * values['direct-strong'].passed;
    const expectedElapsedMs = (1 - probability) * values.cascade.elapsedMs + probability * values['direct-strong'].elapsedMs;
    return {basis, status: 'matched', controlProbability: probability, expectedPassed, expectedElapsedMs,
      observedMinusExpectedPassed: values.routed.passed - expectedPassed,
      observedMinusExpectedElapsedMs: values.routed.elapsedMs - expectedElapsedMs};
  });
  return {arms: values, ratios: comparisons, perTask, allPassed, routedGain, mixtures, productionQualified: false};
}
