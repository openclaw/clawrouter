import assert from 'node:assert/strict';
import test from 'node:test';
import { medianChartEstimate, parseChartNumber, readNumericChart } from '../scripts/fusion-numeric-chart.mjs';
import { numericReplay } from '../benchmarks/fusion/fixtures/mega-chart-transfer/numeric.mjs';

function completion(content, finish_reason = 'stop') {
  return { choices: [{ finish_reason, message: { content } }], usage: { total_tokens: 15 } };
}
const options = { models: ['a', 'b', 'c'], imageUrl: 'https://example.org/chart.png', question: 'Estimate humidity.' };

test('accepts one finite scalar or an explicit final answer and rejects ambiguous units or multiple answers', () => {
  for (const [content, expected] of [['+.15e2', 15], ['estimate 3 or 4.\nAnswer: -2', -2], ['0.60Answer: 0.60', null],
    ['Answer: 1\nAnswer: 1', null], ['0.5%', null], ['Infinity', null], ['1e999', null], ['', null], [null, null]]) {
    assert.equal(parseChartNumber(content), expected);
  }
  assert.equal(medianChartEstimate([0.1, 0.9, 0.2]), 0.2);
  assert.equal(medianChartEstimate([null, Number.MAX_VALUE, Number.MAX_VALUE]), Number.MAX_VALUE);
  assert.equal(medianChartEstimate([null, -Number.MAX_VALUE, Number.MAX_VALUE]), 0);
});

test('equal estimates skip the third model and preserve individual usage and chart contents', async () => {
  const seen = [];
  const result = await readNumericChart({ ...options, complete: async request => {
    seen.push(request);
    return completion(request.model === 'a' ? '.40' : '4e-1');
  } });
  assert.deepEqual(seen.map(r => r.model), ['a', 'b']);
  assert.equal(result.value, 0.4);
  for (const r of seen) {
    assert.deepEqual(r.messages[1].content.map(x => x.text ?? x.image_url.url), [options.imageUrl, options.question]);
  }
  assert.deepEqual(result.observations.map(o => o.response.usage.total_tokens), [15, 15]);
});

test('disagreement escalates, incomplete or refused outputs abstain and an empty panel returns null', async () => {
  const run = answers => readNumericChart({ ...options, complete: async ({model}) => answers[model] });
  const result = await run({ a: completion('0'), b: completion('10'), c: completion('4') });
  assert.equal(result.value, 4);
  const refused = { choices: [{ finish_reason: 'stop', message: { refusal: 'declined', content: '50' } }] };
  assert.equal((await run({ a: completion('1', 'length'), b: refused, c: completion('0.125') })).value, 0.125);
  assert.equal((await run({ a: completion(''), b: refused, c: completion('none') })).value, null);
  let calls = 0;
  await assert.rejects(readNumericChart({ ...options, models: ['a', 'b', ''], complete: () => calls++ }));
  assert.equal(calls, 0);
  await assert.rejects(readNumericChart({ ...options, complete: async () => { throw new Error('upstream'); } }), /upstream/);
});

test('replay verifies every singleton grade before returning panel comparisons', async () => {
  const row = { task: 'humidity', index: 0, target: 0.5,
    answers: { a: '0.4', b: '0.50', c: '0.6' }, native: { a: 0, b: 1, c: 0 } };
  const input = { rows: [row], models: {}, panels: [['a', 'b', 'c']] };
  const { panels: [report] } = await numericReplay(input);
  assert.equal(report.all.scores.conditional.micro, 1);
  assert.equal(report.tail.conditionalCalls, 3);
  row.native.a = 0.5;
  await assert.rejects(numericReplay(input), /grade mismatch/);
});
