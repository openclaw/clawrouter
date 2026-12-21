import assert from 'node:assert/strict';
import test from 'node:test';
import { forecastThresholdReplay, readerOrder } from '../benchmarks/fusion/fixtures/forecastbench-frontier-variants/threshold.mjs';

const models = ['gpt', 'claude', 'gemini'];

test('selects the earlier pair on tied agreement and treats a probability of half as above', () => {
  assert.deepEqual(readerOrder(models, [{ gpt: 0.5, claude: 0.51, gemini: 0.49 }]).order, models);
  assert.deepEqual(readerOrder(models, [{ gpt: 0.8, claude: 0.7, gemini: 0.6 }]).order, models);
});

test('transfers October pair order without November labels changing dispatch or reader selection', async () => {
  const row = (gpt, claude, gemini, outcome) => ({ stratum: 'retail', forecasts: { gpt, claude, gemini }, outcome });
  const cases = [row(0.9, 0.3, 0.8, true), row(0.1, 0.8, 0.4, false)];
  const origin = cases => ({ eligible: cases.length, dropped: {}, cases });
  const input = { models, settings: {}, origins: { '2026-10-25': origin(cases), '2026-11-22': origin([...cases]) } };
  const result = await forecastThresholdReplay(input);
  assert.deepEqual(result.order, ['gpt', 'gemini', 'claude']);
  const held = result.november;
  assert.equal(held.fixed.all.calls.decision, 6);
  assert.equal(held.calibrated.all.calls.decision, 4);
  assert.equal(held.calibrated.all.decisions.thresholdPanel.correct, 2);
  input.origins['2026-11-22'].cases = cases.map(r => ({ ...r, outcome: !r.outcome }));
  const flipped = await forecastThresholdReplay(input);
  assert.deepEqual(flipped.order, result.order);
  assert.deepEqual(flipped.november.calibrated.all.calls, held.calibrated.all.calls);
  assert.equal(flipped.november.calibrated.all.decisions.thresholdPanel.correct, 0);
  input.origins['2026-10-25'].cases = [row(null, 0, 0, true)];
  await assert.rejects(forecastThresholdReplay(input), /probability/);
});
