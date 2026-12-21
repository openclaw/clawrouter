import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedForecastReplay } from '../benchmarks/fusion/fixtures/forecastbench-frontier-variants/bounded.mjs';

test('preserves the zero-call comparator and counts dispatches for each probability band', async () => {
  const source = { models: ['a', 'b', 'c'], rows: [
    { target: 1, stratum: 'retail', baseRate: 0.25, answers: { a: '0.4', b: '0.41', c: '0.9' } },
  ] };
  const { all, strata } = await boundedForecastReplay(source);
  assert.equal(all.baseRateBrier, 0.75 ** 2);
  assert.deepEqual(all.bands.map(b => b.calls), [3, 2, 2, 2]);
  assert.equal(strata.retail.fullScore, all.fullScore);
  source.rows[0].answers.c = '1.1';
  await assert.rejects(boundedForecastReplay(source), /probability/);
  source.rows[0].answers.c = '0.9';
  source.rows[0].target = 2;
  await assert.rejects(boundedForecastReplay(source), /binary/);
});
