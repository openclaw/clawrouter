import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { reviewPendingChoices, reviewPendingChoicesByStrength } from '../../../../scripts/fusion-action-review.mjs';

export const Llama = 'meta-llama_Meta-Llama-3.1-70B-Instruct';
export const GPT = 'gpt-4o-2024-05-13', Claude = 'claude-3-5-sonnet-20240620';
const choices = new Map([['A>B', 0], ['B>A', 1], ['A=B', null], [null, null]]);
export const flip = index => index === null ? null : 1 - index;
const choice = text => ({ finish_reason: 'stop', message: { role: 'assistant', content: text } });

export async function archiveReader(root, includeLlama = false) {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', import.meta.url)));
  if (includeLlama) Object.assign(manifest, JSON.parse(await readFile(new URL('llama-manifest.json', import.meta.url))));
  return async function records(file) {
    const bytes = await readFile(path.join(root, file));
    const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.deepEqual(manifest[file], { size: bytes.length, sha });
    return bytes.toString('utf8').trimEnd().split('\n').map(line => JSON.parse(line));
  };
}

export function readVote(judgment) {
  const raw = judgment === null ? null : judgment.decision;
  assert.ok(choices.has(raw), 'unexpected saved verdict');
  return choices.get(raw);
}

export function readStrength(record) {
  const matches = new Set(Array.from(record.judgment.response.matchAll(/\[\[([AB<>=]+)\]\]/g), m => m[1]));
  assert.equal(matches.size, 1, 'ambiguous saved rank');
  const [raw] = matches;
  assert.equal(raw.replace('>>', '>'), record.decision);
  if (raw === 'A=B') return 'insufficient';
  assert.ok(['A>B', 'A>>B', 'B>A', 'B>>A'].includes(raw));
  return (raw.includes('>>') ? 'strong_' : 'slight_') + raw[0];
}

// Carry only opaque alternatives through the real caller helper. Its layout selects the saved vote.
export async function panel(votes, primary, peer, mirrored, strength = false) {
  let calls = 0;
  const run = strength ? reviewPendingChoicesByStrength : reviewPendingChoices;
  const result = await run({
    conversation: 'The two saved responses refer to one case.',
    candidates: ['first', 'second'].map(choice), firstPresentedIndex: Number(mirrored),
    reviewers: [primary, peer], checkOrder: !strength,
    complete(body) {
      const { A, B } = JSON.parse(body.messages[1].content);
      assert.deepEqual([A.text, B.text].sort(), ['first', 'second']);
      calls++;
      assert.equal(body.model, calls === (strength ? 2 : 3) ? peer : primary);
      const position = A.text === 'first' ? 0 : 1;
      const vote = votes[body.model][position];
      const label = strength ? vote : (['A', 'B'][vote] ?? 'insufficient');
      return { choices: [choice(JSON.stringify({ choice: label }))] };
    },
  });
  return { decision: result.index, status: result.status, calls: result.calls, peerCalls: Number(calls === (strength ? 2 : 3)) };
}

export function verifyPair(row, data, model) {
  assert.equal(row.judge_name, 'arena_hard');
  for (const key of Object.keys(data)) assert.ok(isDeepStrictEqual(row[key], data[key]), 'mismatched source ' + key);
  assert.equal(row.judgments.length, 2);
  for (const j of row.judgments) {
    if (j?.judgment) assert.equal(j.judgment.judge_model, model.replace('meta-llama_', 'meta-llama/'));
  }
}
