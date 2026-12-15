import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeFusionCacheStudy } from '../scripts/fusion-cache-study.mjs';

const schedule = [
  { id: 'warm', conditionId: 'task-a/adviser-a', warmup: true },
  { id: 'first', conditionId: 'task-a/adviser-b', warmup: false },
  { id: 'second', conditionId: 'task-b/adviser-a', warmup: false },
];
function row(pair, variant, overrides = {}) {
  return { pairId: pair.id, conditionId: pair.conditionId, variant,
    artifactValid: true, fullValid: true, fullPassed: true,
    inputTokens: 100, cachedInputTokens: 0, inputCostMicros: 100, totalCostMicros: 200, modelMs: 10,
    ...overrides };
}
const records = () => schedule.flatMap(pair => [row(pair, 'baseline'), row(pair, 'candidate')]);

test('cache savings retain warmup spend and expose lost correctness and latency', () => {
  const input = records();
  Object.assign(input[3], { cachedInputTokens: 90, inputCostMicros: 10, totalCostMicros: 110,
    modelMs: 30, artifactValid: false, fullValid: false, fullPassed: false });
  Object.assign(input[5], { cachedInputTokens: 90, inputCostMicros: 10, totalCostMicros: 110 });
  const original = structuredClone(input);
  const result = summarizeFusionCacheStudy(input, schedule);
  assert.deepEqual(input, original);
  assert.equal(result.measuredPairs, 2);
  assert.equal(result.warmupPairs, 1);
  assert.equal(result.physicalCalls, 6);
  assert.equal(result.physicalCostMicros, 1020);
  assert.equal(result.measured.baseline.passed, 2);
  assert.equal(result.measured.candidate.passed, 1);
  assert.equal(result.measured.candidate.rejectedArtifacts, 1);
  assert.equal(result.measured.candidate.testFailures, 0);
  assert.deepEqual(result.pairedOutcomes, { bothPass: 1, baselineOnlyPass: 1, candidateOnlyPass: 0, bothFail: 0 });
  assert.deepEqual(result.savings.inputCostMicros, { absolute: 180, fraction: 0.9 });
  assert.deepEqual(result.savings.totalCostMicros, { absolute: 180, fraction: 0.45 });
  assert.deepEqual(result.savings.modelMs, { absolute: -20, fraction: -1 });
  assert.equal(result.qualifiedProductionGain, false);
});

test('reports runtime failures, recovery and zero-cost baselines without division by zero', () => {
  const input = records().map(value => ({ ...value, inputCostMicros: 0, totalCostMicros: 0 }));
  input[2].fullPassed = false;
  input[4].fullPassed = input[5].fullPassed = false;
  const result = summarizeFusionCacheStudy(input, schedule);
  assert.equal(result.measured.baseline.testFailures, 2);
  assert.equal(result.measured.candidate.testFailures, 1);
  assert.equal(result.pairedOutcomes.candidateOnlyPass, 1);
  assert.equal(result.pairedOutcomes.bothFail, 1);
  assert.equal(result.savings.totalCostMicros.fraction, null);
});

test('rejects missing, duplicate, unknown and mismatched paired records', () => {
  const input = records();
  assert.throws(() => summarizeFusionCacheStudy(input.slice(1), schedule), /incomplete_cache_study/);
  for (const [field, value, error] of [['pairId', 'missing', 'unknown_cache_record'],
    ['variant', 'other', 'unknown_cache_record'], ['conditionId', 'changed', 'mismatched_cache_condition']]) {
    const changed = structuredClone(input); changed[0][field] = value;
    assert.throws(() => summarizeFusionCacheStudy(changed, schedule), new RegExp(error));
  }
  input[1] = input[0];
  assert.throws(() => summarizeFusionCacheStudy(input, schedule), /duplicate_cache_record/);
  assert.throws(() => summarizeFusionCacheStudy(records(), [schedule[0], schedule[0]]), /duplicate_cache_pair/);
  assert.throws(() => summarizeFusionCacheStudy([], [{ ...schedule[0] }]), /missing_measured_cache_pairs/);
});

test('rejects incomplete native grading and inconsistent artifacts', () => {
  for (const overrides of [{ fullValid: false }, { artifactValid: false },
    { artifactValid: false, fullValid: false, fullPassed: true }]) {
    const input = records(); Object.assign(input[0], overrides);
    assert.throws(() => summarizeFusionCacheStudy(input, schedule), /incomplete_cache_grading/);
  }
});

test('rejects invalid usage, costs, timings and overflowing totals', () => {
  for (const overrides of [{ inputTokens: 0.5 }, { cachedInputTokens: 101 }, { inputCostMicros: 201 },
    { modelMs: Infinity }, { modelMs: -1 }, { totalCostMicros: NaN }, { fullPassed: 1 }]) {
    const input = records(); Object.assign(input[0], overrides);
    assert.throws(() => summarizeFusionCacheStudy(input, schedule));
  }
  const input = records().map(value => ({ ...value, totalCostMicros: Number.MAX_SAFE_INTEGER }));
  assert.throws(() => summarizeFusionCacheStudy(input, schedule), /cache_total_overflow/);
});
