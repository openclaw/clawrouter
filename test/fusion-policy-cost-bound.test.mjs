import assert from 'node:assert/strict';
import test from 'node:test';
import { policyCostBound } from '../scripts/fusion-policy-cost-bound.mjs';

const row = (id, mode, cost, normalized = cost, fullPassed = true) =>
  ({ id, mode, costMicros: cost, normalizedMicros: normalized, fullPassed });
const group = (taskIds, allowedModes = ['strong', 'fusion']) => ({ taskIds, allowedModes });

test('rejects a policy when even optimistic normalized savings miss the limit', () => {
  const rows = [row('a', 'strong', 100), row('a', 'fusion', 20, 95),
    row('b', 'strong', 100), row('b', 'fusion', 30, 96)];
  const result = policyCostBound(rows, [group(['a', 'b'], ['fusion'])]);
  assert.deepEqual(result.lowerBound, { costMicros: 50, normalizedMicros: 191 });
  assert.equal(result.reason, 'insufficient_cost_savings');
  assert.equal(result.rejected, true);
});

test('keeps source repetitions together and excludes modes that lose a success', () => {
  const rows = [row('a1', 'strong', 100), row('a1', 'fusion', 1),
    row('a2', 'strong', 100), row('a2', 'fusion', 1, 1, false)];
  assert.equal(policyCostBound(rows, [group(['a1', 'a2'])]).lowerBound.costMicros, 200);
  const rejected = policyCostBound(rows, [group(['a1', 'a2'], ['fusion'])]);
  assert.equal(rejected.reason, 'lost_baseline_success');
  assert.equal(rejected.lowerBound, null);
});

test('separate optimistic minima are not reported as a viable policy', () => {
  const rows = [row('a', 'strong', 100), row('a', 'cheap', 1, 200), row('a', 'fusion', 200, 1)];
  const result = policyCostBound(rows, [group(['a'], ['cheap', 'fusion'])]);
  assert.deepEqual(result.lowerBound, { costMicros: 1, normalizedMicros: 1 });
  assert.equal(result.rejected, false);
  assert.equal(result.qualifies, false);
  assert.equal(result.reason, 'requires_prospective_validation');
});

test('does not choose a different mode for each repetition of one source', () => {
  const rows = [row('a1', 'strong', 100), row('a1', 'fusion', 1),
    row('a2', 'strong', 100), row('a2', 'fusion', 199)];
  const result = policyCostBound(rows, [group(['a1', 'a2'])]);
  assert.equal(result.lowerBound.costMicros, 200);
  assert.equal(result.rejected, true);
});

test('validates complete paired coverage and exact accounting', () => {
  const rows = [row('a', 'strong', 100), row('a', 'fusion', 90)];
  assert.equal(policyCostBound(rows, [group(['a'])]).rejected, false);
  assert.throws(() => policyCostBound([...rows, rows[0]], [group(['a'])]), /duplicate_observation/);
  assert.throws(() => policyCostBound(rows, [group(['a']), group(['a'])]), /overlapping_groups/);
  assert.throws(() => policyCostBound(rows, [group(['a'], ['missing'])]), /missing_paired_observation/);
  assert.throws(() => policyCostBound(rows, [group(['missing'])]), /missing_baseline/);
  assert.throws(() => policyCostBound([...rows, row('b', 'strong', 1)], [group(['a'])]), /ungrouped_observations/);
  assert.throws(() => policyCostBound([row('a', 'strong', -1)], [group(['a'], ['strong'])]), /invalid_cost/);
  assert.throws(() => policyCostBound([row('a', 'strong', Number.MAX_SAFE_INTEGER), row('b', 'strong', 1)],
    [group(['a', 'b'], ['strong'])]), /cost_sum_overflow/);
});
