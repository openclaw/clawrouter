import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareCompilers } from '../benchmarks/fusion/fixtures/jmespath-jq-migration/compiler-score.mjs';

test('one generation per reusable compiler is charged across the full workload', async () => {
  const read = (file) =>
    JSON.parse(
      readFileSync(new URL('../benchmarks/fusion/fixtures/jmespath-jq-migration/' + file, import.meta.url)),
    );
  const data = read('compiler-grades.json'),
    original = read('panel.json'),
    transfer = read('compiler-panel.json');
  const result = await compareCompilers(
    data,
    original,
    transfer,
    read('compiler-aws-panel.json'),
    read('compiler-informed.json'),
  );
  assert.deepEqual(result, read('compiler-results.json'));
  assert.deepEqual(Object.values(result.portfolioGeneration).map((u) => u.calls), [2, 2, 3]);
  assert.deepEqual(Object.values(result.transferDirectGeneration).map((u) => u.calls), [
    transfer.length,
    transfer.length,
  ]);
  assert.equal(result.portfolioGeneration.repeat.missingReceipts, 0);
  assert.equal(result.portfolioGeneration.recovered.missingReceipts, 1);
  for (const panel of Object.values(result.panels)) {
    for (const policy of Object.values(panel.paired)) {
      assert.equal(policy.losses.length, 0);
      assert.equal(policy.full, panel.single.qwen.full + policy.wins.length);
    }
  }
});
