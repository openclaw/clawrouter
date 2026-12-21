// Run both public callers over each archived packet and count actual callback dispatches.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { poolFusionLabelScores, selectFusionLabel } from '../../../../scripts/fusion-label-scores.mjs';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const packet = JSON.parse(line);
  const full = poolFusionLabelScores(packet);
  const callbacks = [];
  const decision = await selectFusionLabel({
    prompt: packet[0].prompt,
    read({ model, prompt }) {
      const reading = packet.find(r => r.model === model && r.prompt === prompt);
      if (!reading || callbacks.includes(model)) throw new Error('unexpected reader dispatch');
      callbacks.push(model);
      return reading;
    },
  });
  assert.equal(decision.choice, full.choice);
  assert.deepEqual(decision.modelsUsed, callbacks);
  if (!process.stdout.write(JSON.stringify({ ...full, callbacks }) + '\n')) await once(process.stdout, 'drain');
}
