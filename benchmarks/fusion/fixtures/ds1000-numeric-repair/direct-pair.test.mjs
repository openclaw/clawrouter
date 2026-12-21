import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizePairs } from './direct-pair.mjs';

const draw = (publicPass, held, time) => ({
  public: publicPass,
  held: [held],
  full: publicPass && held,
  available: true,
  prompt_tokens: 2,
  output_tokens: 3,
  elapsed_ns: time,
});

test('a public-passing wrong lead hides a full peer solution; reversing order avoids it', async () => {
  const row = { id: 1, scores: { qwen: draw(true, false, 7), llama: draw(true, true, 11) } };
  const report = await summarizePairs([row]);
  assert.deepEqual(report.coverage.llamaOnly, [1]);
  assert.deepEqual(report.routes.qwenThenLlama.hiddenFullRescues, [1]);
  assert.equal(report.routes.qwenThenLlama.calls, 1);
  assert.equal(report.routes.llamaThenQwen.full, 1);
});

test('retain a rejected lead until the peer actually passes; charge the attempted peer', async () => {
  const rows = [
    { id: 2, scores: { qwen: draw(false, true, 5), llama: draw(true, false, 6) } },
    { id: 3, scores: { qwen: draw(false, false, 4), llama: draw(false, true, 8) } },
  ];
  const { routes } = await summarizePairs(rows);
  assert.deepEqual(routes.qwenThenLlama.heldLosses, [2]);
  assert.equal(routes.qwenThenLlama.elapsedNs, 23);
  assert.equal(routes.llamaThenQwen.calls, 3);
  assert.equal(routes.llamaThenQwen.held, 1);
});
