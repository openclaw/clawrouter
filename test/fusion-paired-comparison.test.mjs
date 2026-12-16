import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { qualifyPairedComparison } from '../scripts/fusion-paired-comparison.mjs';

const plan = () => ({ candidate: 'fusion', controls: ['cheap', 'strong'], rounds: 6,
  profiles: [{ id: 'public', maximumRatio: 1.05 }, { id: 'heldout', maximumRatio: 0.95 }],
  samples: Array.from({ length: 2 }, (_, run) => ['public', 'heldout'].flatMap(profile =>
    Array.from({ length: 6 }, (_, round) => ['fusion', 'cheap', 'strong'].map(variant =>
      ({ run, profile, round, variant, value: variant === 'fusion' ? 90 : 100 }))).flat())).flat() });

test('requires every control and profile to pass independently in every run', () => {
  const input = plan(), before = structuredClone(input);
  assert.equal(qualifyPairedComparison(input).qualified, true);
  assert.deepEqual(input, before);
  input.samples.filter(s => s.run === 1 && s.profile === 'heldout' && s.variant === 'strong').forEach(s => { s.value = 80; });
  const result = qualifyPairedComparison(input);
  assert.equal(result.qualified, false);
  assert.equal(result.comparisons.filter(c => !c.passed).length, 1);
  assert.equal(result.comparisons.find(c => !c.passed).control, 'strong');
});

test('uses median paired ratios instead of ratio of medians, including even rounds', () => {
  const input = plan();
  for (const sample of input.samples) {
    if (sample.variant === 'fusion') sample.value = [90, 90, 90, 110, 110, 110][sample.round];
  }
  const result = qualifyPairedComparison(input);
  assert.equal(result.comparisons[0].medianPairedRatio, 1);
  assert.deepEqual(result.comparisons[0].pairedRatios, [0.9, 0.9, 0.9, 1.1, 1.1, 1.1]);
  assert.equal(result.qualified, false);
  const odd = plan(); odd.rounds = 3; odd.samples = odd.samples.filter(s => s.round < 3);
  odd.samples.forEach(s => { s.value = (s.variant === 'fusion' ? [100, 10, 20] : [1, 100, 1000])[s.round]; });
  assert.equal(qualifyPairedComparison(odd).comparisons[0].medianPairedRatio, 0.1);
});

test('rejects missing, duplicate, extra, unknown and non-finite measurements', () => {
  for (const change of [p => p.samples.pop(), p => p.samples.push(p.samples[0]),
    p => { p.samples[1] = { ...p.samples[0] }; }, p => { p.samples[0].variant = 'unknown'; },
    p => { p.samples[0].profile = 'unknown'; }, p => { p.samples[0].run = 2; },
    p => { p.samples[0].round = 6; }, p => { p.samples[0].value = 0; },
    p => { p.samples[0].value = NaN; }, p => { p.samples[0].value = Infinity; }]) {
    const input = plan(); change(input); assert.throws(() => qualifyPairedComparison(input));
  }
});

test('rejects ambiguous or unbounded plans and overflowed ratios', () => {
  for (const change of [p => { p.controls = ['fusion']; }, p => { p.controls = ['cheap', 'cheap']; },
    p => { p.profiles[1].id = 'public'; }, p => { p.profiles[0].maximumRatio = 0; },
    p => { p.runs = 1; }, p => { p.rounds = 0; }, p => { p.rounds = 65; },
    p => { p.samples[0].value = Number.MAX_VALUE; p.samples[1].value = Number.MIN_VALUE; }]) {
    const input = plan(); change(input); assert.throws(() => qualifyPairedComparison(input));
  }
});

test('identifiers cannot collide through separators', () => {
  const input = plan(); input.candidate = 'a,b'; input.controls = ['a', 'b'];
  input.samples.forEach(s => { s.variant = ({ fusion: 'a,b', cheap: 'a', strong: 'b' })[s.variant]; });
  assert.equal(qualifyPairedComparison(input).qualified, true);
});

test('replays the complete bounded synthesis study without changing its rejection', async () => {
  const report = JSON.parse(await readFile(new URL('../docs/fusion-spew-bounded-results.json', import.meta.url)));
  const csv = (await readFile(new URL('../docs/fusion-spew-bounded-samples.csv', import.meta.url), 'utf8')).trim().split('\n');
  const headers = csv.shift().trim().split(',');
  const samples = csv.map(line => Object.fromEntries(line.trim().split(',').map((value, index) => [headers[index], value])))
    .map(row => ({ run: Number(row.run) - 1, profile: row.label + '/' + row.size, round: Number(row.round), variant: row.variant, value: Number(row.nsPerOp) }));
  const result = qualifyPairedComparison({ samples, candidate: 'fusion', controls: ['mixed', 'solo'], rounds: 6,
    profiles: [['public', 4], ['public', 16], ['heldout', 8], ['heldout', 64]]
      .map(([label, size]) => ({ id: label + '/' + size, maximumRatio: label === 'heldout' ? 0.95 : 1.05 })) });
  assert.equal(result.qualified, report.qualifiedLatencyGain);
  assert.equal(result.qualified, false);
  for (const row of result.comparisons) {
    const expected = report.primaryComparisons[row.run].find(c => c.label + '/' + c.size === row.profile && c.parent === row.control);
    assert.equal(row.medianPairedRatio, expected.medianPairedRatio);
    assert.equal(row.passed, expected.passed);
  }
});


test('sample order does not affect the result and threshold equality passes', () => {
  const input = plan();
  input.samples.filter(s => s.variant === 'fusion').forEach(s => { s.value = s.profile === 'heldout' ? 95 : 105; });
  const expected = qualifyPairedComparison(input);
  assert.equal(expected.qualified, true);
  input.samples.reverse();
  assert.deepEqual(qualifyPairedComparison(input), expected);
  for (const change of [p => { p.controls = Array(1); }, p => { p.profiles = Array(1); }]) {
    const invalid = plan(); change(invalid); assert.throws(() => qualifyPairedComparison(invalid));
  }
});


test('finite extreme ratios retain a positive finite median', () => {
  for (const value of [Number.MIN_VALUE, Number.MAX_VALUE]) {
    const input = plan();
    input.profiles.forEach(p => { p.maximumRatio = value; });
    input.samples.forEach(s => { s.value = s.variant === 'fusion' ? value : 1; });
    const result = qualifyPairedComparison(input);
    assert.equal(result.qualified, true);
    assert.ok(result.comparisons.every(c => c.medianPairedRatio === value));
  }
});
