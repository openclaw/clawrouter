import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from './score.mjs';

function candidate(publicPass, heldPass, elapsed, available = true) {
  return {
    public: publicPass,
    held: [heldPass],
    full: publicPass && heldPass,
    available,
    prompt_tokens: 5,
    output_tokens: 2,
    elapsed_ns: elapsed,
  };
}

test('an exposed pass stops every writer even on a latent failure', async () => {
  const report = await summarize([{ id: 17, scores: { anchor: candidate(true, false, 8) } }]);
  assert.deepEqual(report.coverage.publicPassHiddenFailure, [17]);
  for (const result of Object.values(report.results)) {
    assert.equal(result.held, 0);
    assert.equal(result.falsePublicPass, 1);
    assert.deepEqual(result.legs, { anchor: 1 });
  }
});

test('cross-model arms use the same triggers and charge an unavailable repair before escalation', async () => {
  const row = {
    id: 18,
    scores: {
      anchor: candidate(false, false, 2),
      qwenBlind: candidate(false, false, 3),
      qwenRepair: candidate(false, false, 4, false),
      llamaBlind: candidate(true, true, 8),
      llamaRepair: candidate(true, false, 9),
    },
  };
  const { results, contrasts, coverage } = await summarize([row]);
  assert.deepEqual(coverage.llamaOnlyRescues, [18]);
  assert.equal(results.repairThenLlamaBlind.elapsedNs, 14);
  assert.equal(results.repairThenLlamaRepair.elapsedNs, 15);
  assert.equal(results.repairThenLlamaBlind.held, 1);
  assert.equal(results.repairThenLlamaRepair.held, 0);
  assert.deepEqual(contrasts['repairThenLlamaRepair vs repairThenLlamaBlind'], { wins: [], losses: [18] });
  assert.equal(results.qwenRepair.calls, results.llamaRepair.calls);
});
