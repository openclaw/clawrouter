import assert from 'node:assert/strict';

const variants = ['baseline', 'candidate'];
const totals = ['inputTokens', 'cachedInputTokens', 'inputCostMicros', 'totalCostMicros', 'modelMs'];
const empty = () => ({ calls: 0, passed: 0, rejectedArtifacts: 0, testFailures: 0,
  inputTokens: 0, cachedInputTokens: 0, inputCostMicros: 0, totalCostMicros: 0, modelMs: 0 });

function add(total, row) {
  total.calls++;
  total.passed += Number(row.fullPassed);
  total.rejectedArtifacts += Number(!row.artifactValid);
  total.testFailures += Number(row.artifactValid && !row.fullPassed);
  for (const field of totals) {
    total[field] += row[field];
    assert.ok(Number.isFinite(total[field]) && total[field] <= Number.MAX_SAFE_INTEGER, 'cache_total_overflow');
  }
}

export function summarizeFusionCacheStudy(records, schedule) {
  assert.ok(Array.isArray(schedule) && schedule.length > 0 && schedule.length <= 10000, 'invalid_cache_schedule');
  const pairs = new Map();
  for (const pair of schedule) {
    assert.ok(pair && typeof pair === 'object' && !Array.isArray(pair), 'invalid_cache_pair');
    assert.ok(typeof pair.id === 'string' && pair.id.length > 0, 'invalid_cache_pair_id');
    assert.ok(!pairs.has(pair.id), 'duplicate_cache_pair');
    assert.ok(typeof pair.conditionId === 'string' && pair.conditionId.length > 0, 'invalid_cache_condition');
    assert.equal(typeof pair.warmup, 'boolean', 'invalid_cache_warmup');
    pairs.set(pair.id, { ...pair, records: new Map() });
  }
  assert.ok(schedule.some(pair => !pair.warmup), 'missing_measured_cache_pairs');
  assert.ok(Array.isArray(records) && records.length === schedule.length * variants.length, 'incomplete_cache_study');
  for (const row of records) {
    assert.ok(row && typeof row === 'object' && !Array.isArray(row), 'invalid_cache_record');
    const pair = pairs.get(row.pairId);
    assert.ok(pair && variants.includes(row.variant), 'unknown_cache_record');
    assert.equal(row.conditionId, pair.conditionId, 'mismatched_cache_condition');
    assert.ok(!pair.records.has(row.variant), 'duplicate_cache_record');
    for (const field of totals) {
      assert.ok(Number.isFinite(row[field]) && row[field] >= 0 && row[field] <= Number.MAX_SAFE_INTEGER,
        'invalid_cache_measurement');
      if (field !== 'modelMs') assert.ok(Number.isSafeInteger(row[field]), 'invalid_cache_measurement');
    }
    assert.ok(row.cachedInputTokens <= row.inputTokens, 'invalid_cached_tokens');
    assert.ok(row.inputCostMicros <= row.totalCostMicros, 'invalid_cache_cost');
    for (const field of ['artifactValid', 'fullValid', 'fullPassed']) {
      assert.equal(typeof row[field], 'boolean', 'invalid_cache_verdict');
    }
    assert.ok(row.artifactValid ? row.fullValid : !row.fullValid && !row.fullPassed, 'incomplete_cache_grading');
    pair.records.set(row.variant, row);
  }
  const measured = Object.fromEntries(variants.map(variant => [variant, empty()]));
  const physical = Object.fromEntries(variants.map(variant => [variant, empty()]));
  const pairedOutcomes = { bothPass: 0, baselineOnlyPass: 0, candidateOnlyPass: 0, bothFail: 0 };
  let warmupPairs = 0;
  for (const pair of pairs.values()) {
    assert.equal(pair.records.size, variants.length, 'incomplete_cache_pair');
    for (const variant of variants) {
      add(physical[variant], pair.records.get(variant));
      if (!pair.warmup) add(measured[variant], pair.records.get(variant));
    }
    if (pair.warmup) { warmupPairs++; continue; }
    const a = pair.records.get('baseline').fullPassed, b = pair.records.get('candidate').fullPassed;
    pairedOutcomes[a ? b ? 'bothPass' : 'baselineOnlyPass' : b ? 'candidateOnlyPass' : 'bothFail']++;
  }
  const savings = {};
  for (const field of ['inputCostMicros', 'totalCostMicros', 'modelMs']) {
    const baseline = measured.baseline[field], candidate = measured.candidate[field];
    savings[field] = { absolute: baseline - candidate, fraction: baseline === 0 ? null : (baseline - candidate) / baseline };
  }
  const physicalCostMicros = physical.baseline.totalCostMicros + physical.candidate.totalCostMicros;
  assert.ok(Number.isSafeInteger(physicalCostMicros), 'cache_total_overflow');
  return { measuredPairs: schedule.length - warmupPairs, warmupPairs, physicalCalls: records.length,
    measured, physical, pairedOutcomes, savings,
    physicalCostMicros,
    qualifiedProductionGain: false };
}
