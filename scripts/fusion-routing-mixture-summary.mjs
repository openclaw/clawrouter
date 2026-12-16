import assert from 'node:assert/strict';
import {summarizePairedCostReplications} from './fusion-repeatability-summary.mjs';

function lowerMedian(values) {
  const sorted = values.filter(row => row.weight > 0n).sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, row) => sum + row.weight, 0n);
  let mass = 0n;
  for (const row of sorted) {
    mass += row.weight;
    if (2n * mass >= total) return row.value;
  }
  throw new Error('missing_latency_mass');
}

function totals(rows) {
  const result = {
    samples: rows.length,
    passed: rows.filter(row => row.passed).length,
    costMicros: rows.reduce((sum, row) => sum + row.costMicros, 0),
    normalizedMicros: rows.reduce((sum, row) => sum + row.normalizedMicros, 0),
    elapsedMs: rows.reduce((sum, row) => sum + row.elapsedMs, 0),
    p50Ms: lowerMedian(rows.map(row => ({value: row.elapsedMs, weight: 1n}))),
  };
  assert.ok(Number.isSafeInteger(result.costMicros) && Number.isSafeInteger(result.normalizedMicros), 'cost_sum_overflow');
  assert.ok(Number.isFinite(result.elapsedMs), 'elapsed_sum_overflow');
  return result;
}

export function summarizeRoutingMixtures(records, {
  taskIds, repeats, routes, routingOverheads, candidate = 'cascade', control = 'direct-strong',
} = {}) {
  const paired = summarizePairedCostReplications(records, {taskIds, repeats, candidate, control});
  for (const row of records) {
    assert.ok(Number.isFinite(row.elapsedMs) && row.elapsedMs > 0, 'invalid_elapsed_time');
  }
  assert.ok(Array.isArray(routes) && routes.length === taskIds.length, 'incomplete_routes');
  const choices = new Map();
  for (const route of routes) {
    assert.ok(taskIds.includes(route.caseId) && [candidate, control].includes(route.arm), 'invalid_route');
    assert.ok(!choices.has(route.caseId), 'duplicate_route');
    choices.set(route.caseId, route.arm);
  }
  const overheads = new Map();
  if (routingOverheads !== undefined) {
    assert.ok(Array.isArray(routingOverheads) && routingOverheads.length === taskIds.length * repeats.length, 'incomplete_overheads');
    for (const row of routingOverheads) {
      assert.ok(taskIds.includes(row.caseId) && repeats.includes(row.repeat), 'unknown_overhead');
      const key = JSON.stringify([row.caseId, row.repeat]);
      assert.ok(!overheads.has(key), 'duplicate_overhead');
      assert.ok(Number.isSafeInteger(row.costMicros) && row.costMicros >= 0
        && Number.isSafeInteger(row.normalizedMicros) && row.normalizedMicros >= 0
        && Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0, 'invalid_overhead');
      overheads.set(key, row);
    }
  }
  const selected = records.filter(row => choices.get(row.caseId) === row.arm).map(row => {
    const overhead = overheads.get(JSON.stringify([row.caseId, row.repeat]));
    return overhead ? {...row, costMicros: row.costMicros + overhead.costMicros,
      normalizedMicros: row.normalizedMicros + overhead.normalizedMicros,
      elapsedMs: row.elapsedMs + overhead.elapsedMs} : row;
  });
  assert.equal(selected.length, taskIds.length * repeats.length);
  const routed = totals(selected);
  const arms = Object.fromEntries([candidate, control].map(arm => [arm, totals(records.filter(row => row.arm === arm))]));
  const mixture = basis => {
    const low = arms[candidate][basis], high = arms[control][basis], budget = routed[basis];
    if (budget < Math.min(low, high) || budget > Math.max(low, high)) {
      return {basis, status: 'outside_mixture_cost_range', matchedBudgetMicros: budget};
    }
    if (low === high) return {basis, status: 'equal_arm_costs', matchedBudgetMicros: budget};
    const controlProbability = (budget - low) / (high - low);
    assert.ok(Number.isFinite(controlProbability) && controlProbability >= 0 && controlProbability <= 1);
    const weighted = field => (1 - controlProbability) * arms[candidate][field] + controlProbability * arms[control][field];
    let controlWeight = BigInt(budget) - BigInt(low), totalWeight = BigInt(high) - BigInt(low);
    if (totalWeight < 0n) { controlWeight = -controlWeight; totalWeight = -totalWeight; }
    const expected = {
      passed: weighted('passed'), costMicros: weighted('costMicros'), normalizedMicros: weighted('normalizedMicros'),
      elapsedMs: weighted('elapsedMs'),
      p50Ms: lowerMedian(records.map(row => ({value: row.elapsedMs, weight: row.arm === control ? controlWeight : totalWeight - controlWeight}))),
    };
    return {basis, status: 'matched', matchedBudgetMicros: budget, controlProbability, expected,
      routedMinusExpected: {passed: routed.passed - expected.passed, elapsedMs: routed.elapsedMs - expected.elapsedMs,
        p50Ms: routed.p50Ms - expected.p50Ms}};
  };
  return {
    uniqueTasks: paired.uniqueTasks, repeatsPerTask: paired.repeatsPerTask, pairedSamples: paired.pairedSamples,
    routingOverheadIncluded: routingOverheads !== undefined,
    arms, routed, routes: taskIds.map(caseId => ({caseId, arm: choices.get(caseId)})),
    mixtures: ['costMicros', 'normalizedMicros'].map(mixture),
    controlWins: selected.filter(row => !row.passed && records.some(peer => peer.caseId === row.caseId
      && peer.repeat === row.repeat && peer.arm === control && peer.passed)).length,
    interpretation: 'Empirical counterfactual using shared outcomes; task-independent random arm choice, not a live routing trial or significance test.',
    qualifiedProductionGain: false,
  };
}
