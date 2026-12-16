import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeRoutingMixtures} from '../scripts/fusion-routing-mixture-summary.mjs';
const design = {taskIds: ['easy', 'hard'], repeats: [1], routes: [
  {caseId: 'easy', arm: 'cascade'}, {caseId: 'hard', arm: 'direct-strong'},
]};
const rows = () => [
  {caseId: 'easy', repeat: 1, arm: 'cascade', passed: true, publicPassed: true, costMicros: 2, normalizedMicros: 2, elapsedMs: 10},
  {caseId: 'hard', repeat: 1, arm: 'cascade', passed: false, publicPassed: false, costMicros: 2, normalizedMicros: 2, elapsedMs: 90},
  {caseId: 'easy', repeat: 1, arm: 'direct-strong', passed: true, publicPassed: true, costMicros: 10, normalizedMicros: 10, elapsedMs: 30},
  {caseId: 'hard', repeat: 1, arm: 'direct-strong', passed: true, publicPassed: true, costMicros: 10, normalizedMicros: 10, elapsedMs: 30},
];
test('matched mixture keeps failed costs and uses a task-independent probability', () => {
  const result = summarizeRoutingMixtures(rows(), design);
  const actual = result.mixtures[0];
  assert.equal(result.routed.costMicros, 12);
  assert.equal(actual.controlProbability, 0.5);
  assert.equal(actual.expected.costMicros, 12);
  assert.equal(actual.expected.passed, 1.5);
  assert.equal(actual.expected.elapsedMs, 80);
  assert.equal(actual.routedMinusExpected.passed, 0.5);
  assert.equal(actual.routedMinusExpected.elapsedMs, -40);
  assert.equal(result.controlWins, 0);
  assert.equal(result.qualifiedProductionGain, false);
});
test('mixture median comes from weighted outcomes, not interpolated arm medians', () => {
  const result = summarizeRoutingMixtures(rows(), design);
  assert.equal(result.arms.cascade.p50Ms, 10);
  assert.equal(result.arms['direct-strong'].p50Ms, 30);
  assert.equal(result.mixtures[0].expected.p50Ms, 30);
});
test('actual and normalized budgets receive independent matches', () => {
  const records = rows(); records[0].normalizedMicros = 1; records[1].normalizedMicros = 3;
  const result = summarizeRoutingMixtures(records, design);
  assert.equal(result.mixtures[0].controlProbability, 0.5);
  assert.equal(result.mixtures[1].controlProbability, 7 / 16);
});
test('endpoint routing matches the corresponding arm without inventing a gain', () => {
  const allStrong = {...design, routes: design.taskIds.map(caseId => ({caseId, arm: 'direct-strong'}))};
  const result = summarizeRoutingMixtures(rows(), allStrong);
  assert.equal(result.mixtures[0].controlProbability, 1);
  assert.deepEqual(result.mixtures[0].routedMinusExpected, {passed: 0, elapsedMs: 0, p50Ms: 0});
});
test('equal and reversed arm costs are handled explicitly', () => {
  const equal = rows(); for (const row of equal) row.costMicros = 5;
  assert.equal(summarizeRoutingMixtures(equal, design).mixtures[0].status, 'equal_arm_costs');
  const reversed = rows(); for (const row of reversed) row.costMicros = row.arm === 'cascade' ? 10 : 2;
  assert.equal(summarizeRoutingMixtures(reversed, design).mixtures[0].controlProbability, 0.5);
});
test('heterogeneous task costs may put the routed budget outside the mixture range', () => {
  const records = rows(); records[1].costMicros = 100; records[2].costMicros = 100;
  assert.equal(summarizeRoutingMixtures(records, design).mixtures[0].status, 'outside_mixture_cost_range');
});
test('every declared outcome and task decision is required exactly once', () => {
  assert.throws(() => summarizeRoutingMixtures(rows().slice(1), design));
  assert.throws(() => summarizeRoutingMixtures(rows(), {...design, routes: design.routes.slice(1)}));
  assert.throws(() => summarizeRoutingMixtures(rows(), {...design, routes: [design.routes[0], design.routes[0]]}));
  assert.throws(() => summarizeRoutingMixtures(rows(), {...design, routes: [{caseId: 'easy', arm: 'unknown'}, design.routes[1]]}));
});
test('invalid timing and overflowed routed sums fail', () => {
  for (const elapsedMs of [0, NaN, Infinity, -1]) {
    const records = rows(); records[0].elapsedMs = elapsedMs;
    assert.throws(() => summarizeRoutingMixtures(records, design));
  }
  const records = rows(); for (const row of records) row.costMicros = 0;
  records[0].costMicros = Number.MAX_SAFE_INTEGER; records[3].costMicros = Number.MAX_SAFE_INTEGER;
  assert.throws(() => summarizeRoutingMixtures(records, design));
});

test('routing overhead changes only routed outcomes and must cover the exact grid', () => {
  const routingOverheads = design.taskIds.map(caseId => ({caseId, repeat: 1, costMicros: 1, normalizedMicros: 2, elapsedMs: 3}));
  const result = summarizeRoutingMixtures(rows(), {...design, routingOverheads});
  assert.equal(result.routingOverheadIncluded, true);
  assert.equal(result.routed.costMicros, 14);
  assert.equal(result.routed.normalizedMicros, 16);
  assert.equal(result.routed.elapsedMs, 46);
  assert.equal(result.arms.cascade.costMicros, 4);
  assert.equal(result.mixtures[0].controlProbability, 0.625);
  assert.equal(summarizeRoutingMixtures(rows(), design).routingOverheadIncluded, false);
  assert.throws(() => summarizeRoutingMixtures(rows(), {...design, routingOverheads: routingOverheads.slice(1)}));
  assert.throws(() => summarizeRoutingMixtures(rows(), {...design, routingOverheads: [routingOverheads[0], routingOverheads[0]]}));
});
test('routed failures remain visible against the strong control', () => {
  const routes = design.taskIds.map(caseId => ({caseId, arm: 'cascade'}));
  const result = summarizeRoutingMixtures(rows(), {...design, routes});
  assert.equal(result.routed.passed, 1);
  assert.equal(result.controlWins, 1);
  assert.equal(result.routed.costMicros, 4);
});

test('non-binary mixture probability preserves an exact half-mass tie', () => {
  const taskIds = ['a', 'b', 'c', 'd'];
  const controls = [5, 3, 4, 4];
  const records = taskIds.flatMap((caseId, index) => [
    {caseId, repeat: 1, arm: 'cascade', passed: true, publicPassed: true, costMicros: 1, normalizedMicros: 1, elapsedMs: index ? 100 : 1},
    {caseId, repeat: 1, arm: 'direct-strong', passed: true, publicPassed: true, costMicros: controls[index], normalizedMicros: controls[index], elapsedMs: 10},
  ]);
  const routes = taskIds.map((caseId, index) => ({caseId, arm: index ? 'cascade' : 'direct-strong'}));
  const result = summarizeRoutingMixtures(records, {taskIds, repeats: [1], routes});
  assert.equal(result.mixtures[0].controlProbability, 1 / 3);
  assert.equal(result.mixtures[0].expected.p50Ms, 10);
  assert.equal(result.mixtures[0].routedMinusExpected.p50Ms, 90);
});
