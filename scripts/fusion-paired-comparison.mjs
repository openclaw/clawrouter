import assert from 'node:assert/strict';

const identifier = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const median = values => {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  if (ordered.length % 2) return ordered[middle];
  const lower = ordered[middle - 1], upper = ordered[middle], sum = lower + upper;
  return Number.isFinite(sum) ? sum / 2 : lower + (upper - lower) / 2;
};

export function qualifyPairedComparison({ samples, candidate, controls, profiles, runs = 2, rounds }) {
  assert.ok(identifier(candidate), 'invalid_paired_candidate');
  assert.ok(Array.isArray(controls) && controls.length >= 1 && controls.length <= 8
    && [...controls].every(identifier), 'invalid_paired_controls');
  const variants = [candidate, ...controls];
  assert.equal(new Set(variants).size, variants.length, 'duplicate_paired_variant');
  assert.ok(Array.isArray(profiles) && profiles.length >= 1 && profiles.length <= 16
    && [...profiles].every(profile => profile && identifier(profile.id)
      && Number.isFinite(profile.maximumRatio) && profile.maximumRatio > 0), 'invalid_paired_profiles');
  assert.equal(new Set(profiles.map(profile => profile.id)).size, profiles.length, 'duplicate_paired_profile');
  assert.ok(Number.isSafeInteger(runs) && runs >= 2 && runs <= 16, 'invalid_paired_runs');
  assert.ok(Number.isSafeInteger(rounds) && rounds >= 2 && rounds <= 64, 'invalid_paired_rounds');
  const expected = runs * rounds * variants.length * profiles.length;
  assert.ok(expected <= 16384 && Array.isArray(samples) && samples.length === expected, 'incomplete_paired_samples');
  const profileIds = new Set(profiles.map(profile => profile.id));
  const values = new Map();
  const key = (run, profile, round, variant) => JSON.stringify([run, profile, round, variant]);
  for (const sample of samples) {
    assert.ok(sample && Number.isSafeInteger(sample.run) && sample.run >= 0 && sample.run < runs
      && Number.isSafeInteger(sample.round) && sample.round >= 0 && sample.round < rounds
      && profileIds.has(sample.profile) && variants.includes(sample.variant)
      && Number.isFinite(sample.value) && sample.value > 0, 'invalid_paired_sample');
    const id = key(sample.run, sample.profile, sample.round, sample.variant);
    assert.ok(!values.has(id), 'duplicate_paired_sample');
    values.set(id, sample.value);
  }
  const comparisons = [];
  for (let run = 0; run < runs; run++) for (const profile of profiles) for (const control of controls) {
    const pairedRatios = Array.from({ length: rounds }, (_, round) => {
      const ratio = values.get(key(run, profile.id, round, candidate)) / values.get(key(run, profile.id, round, control));
      assert.ok(Number.isFinite(ratio) && ratio > 0, 'invalid_paired_ratio');
      return ratio;
    });
    const medianPairedRatio = median(pairedRatios);
    comparisons.push({ run, profile: profile.id, control, pairedRatios, medianPairedRatio,
      passed: medianPairedRatio <= profile.maximumRatio });
  }
  return { qualified: comparisons.every(comparison => comparison.passed), comparisons };
}
