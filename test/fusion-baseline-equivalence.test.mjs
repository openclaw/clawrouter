import assert from 'node:assert/strict';
import test from 'node:test';
import { compareBaselineSnapshots } from '../scripts/fusion-baseline-equivalence.mjs';
import { runVerifiedRefinement } from '../scripts/fusion-verified-refinement.mjs';

const a = 'a'.repeat(64), b = 'b'.repeat(64);
const baseline = [{ id: 'default', sha256: a }, { id: 'configured', sha256: a }];
const compare = candidate => compareBaselineSnapshots({ expectedIds: ['default', 'configured'], baseline, candidate });

test('compares complete inventories independently of execution order without mutation', () => {
  const candidate = structuredClone(baseline).reverse();
  const before = structuredClone(candidate);
  assert.deepEqual(compare(candidate), { passed: true, cases: 2, differences: [] });
  assert.deepEqual(candidate, before);
  assert.deepEqual(compare([{ id: 'default', sha256: b }, baseline[1]]), {
    passed: false, cases: 2, differences: [{ id: 'default', baselineSha256: a, candidateSha256: b }],
  });
});

test('rejects absent, repeated, substituted and malformed records on either side', () => {
  for (const rows of [[], baseline.slice(0, 1), [...baseline, baseline[0]], [baseline[0], baseline[0]],
    [baseline[0], { id: 'unplanned', sha256: a }], [baseline[0], { id: 'configured', sha256: 'bad' }],
    [baseline[0], { id: 'configured', sha256: a.toUpperCase() }], [baseline[0], null]]) {
    assert.throws(() => compare(rows));
    assert.throws(() => compareBaselineSnapshots({ expectedIds: ['default', 'configured'], baseline: rows, candidate: baseline }));
  }
  for (const expectedIds of [[], ['default', 'default'], [''], [' '], [null], ['x'.repeat(257)], Array(10001).fill('x')]) {
    assert.throws(() => compareBaselineSnapshots({ expectedIds, baseline, candidate: baseline }));
  }
});

test('a faster candidate with changed configured behavior cannot replace the verified baseline', async () => {
  const changed = { quality: [1], snapshots: [baseline[0], { id: 'configured', sha256: b }] };
  const result = await runVerifiedRefinement({
    artifact: { quality: [10], snapshots: baseline }, attempts: [{ id: 'optimize', model: 'test/model', maxCostMicros: 0 }],
    budgetMicros: 0,
    invoke: async () => ({ artifact: changed, costMicros: 0 }),
    verify: async ({ artifact }) => ({ ...compare(artifact.snapshots), quality: artifact.quality }),
  });
  assert.deepEqual(result.artifact.quality, [10]);
  assert.equal(result.steps[0].status, 'failed-verification');
});
