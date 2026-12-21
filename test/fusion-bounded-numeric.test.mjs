import assert from 'node:assert/strict';
import test from 'node:test';
import { medianChartEstimate, readNumericChart, readNumericEstimate } from '../scripts/fusion-numeric-chart.mjs';

const models = ['a', 'b', 'c'];
const completion = value => ({ choices: [{ finish_reason: 'stop', message: { content: String(value) } }] });

test('bounds the actual midpoint deviation from every possible full median', async () => {
  const domain = [null, -Number.MAX_VALUE, -2, -Number.MIN_VALUE, 0, Number.MIN_VALUE, 1, 3, Number.MAX_VALUE];
  for (const a of domain) for (const b of domain) for (const c of domain) {
    const answers = { a, b, c };
    const full = medianChartEstimate([a, b, c]);
    for (const maxPanelDeviation of [0, Number.MIN_VALUE, 1, Number.MAX_VALUE]) {
      let calls = 0;
      const result = await readNumericEstimate({ models, maxPanelDeviation, read: async m => {
        calls++;
        return completion(answers[m]);
      } });
      assert.equal(result.value === null, full === null);
      if (full !== null) assert.ok(Math.abs(result.value - full) <= maxPanelDeviation);
      if (a === null || b === null) assert.equal(calls, 3);
      if (maxPanelDeviation === 0) assert.equal(calls, a !== null && a === b ? 2 : 3);
    }
  }
});

test('thresholds the representable error at both endpoints and preserves chart transport accounting', async () => {
  const run = async maxPanelDeviation => {
    const calls = [];
    const result = await readNumericChart({ models, question: 'What value is plotted?',
      imageUrl: 'https://example.org/plot.png', maxPanelDeviation, complete: async ({ model }) => {
        calls.push(model);
        return completion({ a: 2, b: 4, c: 20 }[model]);
      } });
    return [result.value, calls];
  };
  assert.deepEqual(await run(1), [3, ['a', 'b']]);
  assert.deepEqual(await run(0.999), [4, models]);
  assert.deepEqual(await run(undefined), [4, models]);
  let calls = 0;
  for (const maxPanelDeviation of [-1, null, true, '0.1', Infinity, NaN]) {
    await assert.rejects(readNumericEstimate({ models, maxPanelDeviation, read: async () => { calls++; } }), /deviation/);
  }
  assert.equal(calls, 0);
});

test('replay counts actual dispatched calls and validates refusals and native scores', async () => {
  const { evaluateBands } = await import('../benchmarks/fusion/fixtures/mega-chart-transfer/bounded.mjs');
  const score = (v, y) => v === null ? 0 : Number(v === y);
  const row = { answers: { a: '2', b: '4', c: '6' }, target: 4, native: { a: 0, b: 1, c: 0 } };
  const options = { models, rows: [row], limits: [0, 1], invoke: readNumericEstimate, score };
  const r = await evaluateBands(options);
  assert.deepEqual(r.bands.map(b => [b.calls, b.score, b.maxDeviation]), [[3, 1, 0], [2, 0, 1]]);
  await assert.rejects(evaluateBands({ ...options, invoke: async () => ({value: null}) }), /abstention/);
  row.native.a = 1;
  await assert.rejects(evaluateBands(options), /native grade/);
});
