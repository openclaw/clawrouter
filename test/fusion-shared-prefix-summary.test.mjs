import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeSharedPrefixEvidence} from '../scripts/fusion-shared-prefix-summary.mjs';
const fixture = () => {
  const records = [], comparisons = [];
  for (const repeat of [1, 2]) {
    for (const arm of ['cheap-only', 'repair-first', 'strong-fallback', 'direct-strong']) records.push({task: 'one', repeat, arm,
      publicPassed: arm !== 'cheap-only', passed: arm !== 'cheap-only', costMicros: arm === 'direct-strong' ? 100 : arm === 'strong-fallback' ? 110 : arm === 'repair-first' ? 20 : 10,
      normalizedMicros: arm === 'direct-strong' ? 100 : arm === 'strong-fallback' ? 110 : arm === 'repair-first' ? 20 : 10, elapsedMs: arm === 'cheap-only' ? 5 : 10});
    comparisons.push({task: 'one', repeat, prefixPassed: false, prefixElapsedMs: 5, physicalCostMicros: 120,
      physicalCalls: [{branch: 'prefix', stage: 'draft', costMicros: 10}, {branch: 'repair-first', stage: 'draft-repair', costMicros: 10}, {branch: 'strong-fallback', stage: 'strong-fallback', costMicros: 100}],
      branches: {'repair-first': {lastStage: 'draft-repair', tailElapsedMs: 5, attributedElapsedMs: 10}, 'strong-fallback': {lastStage: 'strong-fallback', tailElapsedMs: 5, attributedElapsedMs: 10}}});
  }
  return {records, comparisons, options: {taskIds: ['one'], repeats: [1, 2]}};
};
const summarize = data => summarizeSharedPrefixEvidence(data.records, data.comparisons, data.options);
test('actual cheap rescues can satisfy the bounded development criterion', () => {
  const result = summarize(fixture());
  assert.equal(result.gate, true);assert.equal(result.successfulRepairs, 2);assert.equal(result.cheapWins, 2);assert.equal(result.productionQualified, false);
});
test('cheap-only successes and strong-only rescues do not establish cheap repair gains', () => {
  const noWin = fixture();
  for (const row of noWin.records) {row.passed = true;row.publicPassed = true;if (row.arm !== 'direct-strong') {row.costMicros = 10;row.elapsedMs = 5;}}
  for (const c of noWin.comparisons) {c.prefixPassed = true;c.physicalCalls = c.physicalCalls.slice(0, 1);c.physicalCostMicros = 10;for (const b of Object.values(c.branches)) {b.lastStage = 'draft';b.tailElapsedMs = 0;b.attributedElapsedMs = 5;}}
  assert.equal(summarize(noWin).gate, false);
  const fallback = fixture();for (const c of fallback.comparisons) {c.physicalCalls[1].stage = 'strong-fallback';c.branches['repair-first'].lastStage = 'strong-fallback';}
  assert.equal(summarize(fallback).gate, false);
});
test('quality loss and either cost basis can block a lead', () => {
  for (const field of ['passed', 'normalizedMicros', 'elapsedMs']) {
    const data = fixture();const row = data.records.find(row => row.arm === 'repair-first');row[field] = field === 'passed' ? false : 1000;
    if (field === 'elapsedMs') {data.comparisons[0].branches['repair-first'].tailElapsedMs = 995;data.comparisons[0].branches['repair-first'].attributedElapsedMs = 1000;}
    assert.equal(summarize(data).gate, false);
  }
});
test('duplicate comparisons, outcome identities and physical repairs are rejected', () => {
  const comparisons = fixture();comparisons.comparisons[1] = structuredClone(comparisons.comparisons[0]);assert.throws(() => summarize(comparisons), /duplicate_or_unknown/);
  const rows = fixture();rows.records[0].arm = 'repair-first';assert.throws(() => summarize(rows));
  const calls = fixture();calls.comparisons[0].physicalCalls.push(structuredClone(calls.comparisons[0].physicalCalls[1]));assert.throws(() => summarize(calls), /duplicate_shared_call/);
});
test('prefix verdicts, final stages and physical costs must agree', () => {
  const attribution = fixture();attribution.records.find(row => row.arm === 'repair-first').costMicros++;assert.throws(() => summarize(attribution), /changed_shared_attributed_cost/);
  const cost = fixture();cost.comparisons[0].physicalCostMicros++;assert.throws(() => summarize(cost), /changed_shared_total_cost/);
  const verdict = fixture();verdict.records[0].publicPassed = true;assert.throws(() => summarize(verdict), /changed_shared_verdict/);
  const stage = fixture();stage.comparisons[0].branches['repair-first'].lastStage = 'draft';assert.throws(() => summarize(stage), /changed_shared_final_stage/);
});

test('reused draft branches cannot change full verdicts or omit prefix timing', () => {
  const reused = fixture(), c = reused.comparisons[0];
  c.prefixPassed = true;c.physicalCalls = c.physicalCalls.slice(0, 1);c.physicalCostMicros = 10;
  for (const b of Object.values(c.branches)) {b.lastStage = 'draft';b.tailElapsedMs = 0;b.attributedElapsedMs = 5;}
  for (const row of reused.records.filter(row => row.repeat === 1 && row.arm !== 'direct-strong')) {row.publicPassed = true;row.costMicros = 10;row.elapsedMs = 5;row.passed = row.arm !== 'cheap-only';}
  assert.throws(() => summarize(reused), /changed_reused_full_verdict/);
  const tailOnly = fixture();tailOnly.records.find(row => row.arm === 'repair-first').elapsedMs = 5;
  assert.throws(() => summarize(tailOnly), /changed_shared_outcome_time/);
  const cheapTime = fixture();cheapTime.records[0].elapsedMs = 1;
  assert.throws(() => summarize(cheapTime), /changed_shared_prefix_time/);
});
