import assert from 'node:assert/strict';
import test from 'node:test';
import { medianChartEstimate, readChartThreshold, readNumericThreshold } from '../scripts/fusion-numeric-chart.mjs';

const models = ['first', 'second', 'third'];
const completion = (value, finish = 'stop') => ({
  choices: [{ finish_reason: finish, message: { content: String(value) } }], usage: { total_tokens: 7 },
});

test('threshold-only decisions match the full median across ties, boundaries and abstentions', async () => {
  const domain = [null, -3, -1, 0, 1, 2, 4];
  for (const a of domain) for (const b of domain) for (const c of domain) {
    const values = [a, b, c];
    const median = medianChartEstimate(values);
    for (const threshold of [-1, 0, 2]) {
      const called = [];
      const result = await readNumericThreshold({ models, threshold, read: async model => {
        called.push(model);
        return completion(values[models.indexOf(model)]);
      } });
      const count = a !== null && b !== null && (a >= threshold) === (b >= threshold) ? 2 : 3;
      assert.deepEqual(called, models.slice(0, count));
      assert.equal(result.atOrAbove, median === null ? null : median >= threshold);
      assert.equal('value' in result, false);
      assert.deepEqual(result.observations.map(o => o.model), called);
    }
  }
});

test('chart threshold preserves scalar requests, usage and the caller’s units', async () => {
  const requests = [];
  const result = await readChartThreshold({ models, imageUrl: 'https://example.org/chart.png',
    question: 'Estimate relative humidity as a fraction.', threshold: 0.7, complete: async request => {
      requests.push(request);
      return completion(request.model === 'first' ? '0.70' : '0.81');
    } });
  assert.equal(result.atOrAbove, true);
  assert.equal(requests.length, 2);
  for (const r of requests) {
    assert.match(r.messages[0].content, /one finite number/);
    assert.equal(r.messages[1].content[0].image_url.url, 'https://example.org/chart.png');
    assert.equal(r.messages[1].content[1].text, 'Estimate relative humidity as a fraction.');
  }
  assert.deepEqual(result.observations.map(o => o.response.usage.total_tokens), [7, 7]);
});

test('invalid thresholds and reader identities fail before dispatch; transport errors propagate', async () => {
  let calls = 0;
  const read = async () => { calls++; return completion(1); };
  for (const threshold of [null, undefined, NaN, Infinity, '0.5']) {
    await assert.rejects(readNumericThreshold({ models, read, threshold }), /threshold/);
  }
  for (const bad of [['a', 'a', 'c'], ['a', 'b', ' '], ['a', 'b'], Array(3)]) {
    await assert.rejects(readNumericThreshold({ models: bad, read, threshold: 0 }));
  }
  assert.equal(calls, 0);
  await assert.rejects(readNumericThreshold({ models, threshold: 0, read: async model => {
    if (model === 'third') throw new Error('provider unavailable');
    return completion(model === 'first' ? 1 : -1);
  } }), /provider unavailable/);
});

test('truncation, refusal and tool calls abstain even when a choice contains a number', async () => {
  const refused = completion(1);
  refused.choices[0].message.refusal = 'declined';
  const tool = completion(2);
  tool.choices[0].message.tool_calls = [{ id: 'call' }];
  const responses = [completion(3, 'length'), refused, tool];
  const { atOrAbove, observations } = await readNumericThreshold({ models, threshold: 0,
    read: async model => responses[models.indexOf(model)] });
  assert.equal(atOrAbove, null);
  assert.deepEqual(observations.map(o => o.value), [null, null, null]);
});

test('chart alert cutoffs use earlier references and exclude calibration images shared with held cases', async () => {
  const { chartThresholdReplay } = await import('../benchmarks/fusion/fixtures/mega-chart-transfer/threshold.mjs');
  const rows = [0, 2, 4, 100, 35].map((target, index) => ({ task: 'humidity', index, target,
    images: [index >= 3 ? 'shared' : String(index)], answers: { first: '2', second: '3', third: '0' } }));
  const r = await chartThresholdReplay({ panels: [models], rows });
  assert.deepEqual(r.thresholds, { humidity: 2 });
  assert.equal(r.calibration, 3);
  assert.equal(r.removed, 1);
  assert.equal(r.panels[0].decisions.thresholdPanel.tp, 1);
  assert.equal(r.panels[0].calls.exactNumber, 3);
  assert.equal(r.panels[0].calls.decision, 2);
});
