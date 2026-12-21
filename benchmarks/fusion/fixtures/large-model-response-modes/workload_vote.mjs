import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ballot, openBallots } from './peer_vote.mjs';
import { pinnedJson } from './live_store.mjs';

export const inputsPin = 'c88215fd60153176b7739d9f2c49b54d0ab1b617a396122683ed27bd2ad08ec6';
export const keysPin = 'ff723db4deff6b6a187a0a4f76fe9e379a61d5f2443e2ee37aaeb282d2493d7d';

export function render(item, shift) {
  const { choices, options, stem } = item;
  assert.equal(choices.length, options.length);
  assert.ok(Number.isInteger(shift) && shift >= 0 && shift < choices.length);
  const original = choices.map((_, i) => (i + shift) % choices.length);
  const lines = original.map((idx, i) => choices[i] + '. ' + options[idx]);
  return { prompt: 'Choose the best option for the following text.\n\n' + stem + '\n\n' + lines.join('\n'),
    original: Object.fromEntries(choices.map((label, i) => [label, choices[original[i]]])) };
}

export function classify(stem) {
  if (/\bmost likely continuation\?$/i.test(stem)) return 'llama';
  if (/\?$/.test(stem)) return 'qwen';
  if (/[.!?]\s+[^.!?]+$/u.test(stem)) return 'llama';
  return null;
}

export async function collect(folder, acquire) {
  const items = await pinnedJson(join(folder, 'inputs.json'), inputsPin);
  const book = await openBallots(folder, acquire);
  const rows = new Map(items.map(item => [item.id, {}]));
  for (const model of ['qwen', 'llama']) {
    let count = 0;
    for (const item of items) {
      const layouts = item.shift && item.rotatedFirst ? ['rotated', 'original'] :
        item.shift ? ['original', 'rotated'] : ['original'];
      for (const layout of layouts) {
        const view = render(item, layout === 'original' ? 0 : item.shift);
        const request = ballot({ ...item, prompt: view.prompt }, model, null, 96);
        const receipt = await book.record(model + '-' + layout, item, request);
        const row = rows.get(item.id);
        (row[layout] ??= {})[model] = { ...receipt, answer: view.original[receipt.answer] ?? null };
        count++;
        if (book.live && count % 64 === 0) console.log(model, count);
      }
    }
  }
  const binding = await book.finish({ inputs: inputsPin });
  return { items, rows, binding };
}
