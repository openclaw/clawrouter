import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const models = {
  llama: { tag: 'llama3.3:70b-instruct-q4_K_M', digest: 'a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa' },
  qwen: { tag: 'qwen3-coder-next:q4_K_M', digest: 'ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074' },
};
export const labels = ['strong_A', 'strong_B', 'slight_A', 'slight_B', 'insufficient'];
export const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const choice = content => ({ finish_reason: 'stop', message: { role: 'assistant', content } });
const sources = {
  Normal: { sha: '576d636017c223d6e53ed000c84e6efc517e92b7', ids: [0,1,3,4,5,8,10,11,12,13,15,16,17,18,20,23] },
  Constraint: { sha: '7f8fe7356e7423d064d81d2215fde2d882fe28a9', ids: [0,3,6,7,9,10,12,13,14,22,35,36,37,39,42,43] },
};

export async function publishedRows(root, subset) {
  const bytes = await readFile(path.join(root, 'Dataset', 'CaseStudy', subset, 'dataset.json'));
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), sources[subset].sha);
  return JSON.parse(bytes);
}

export async function cohort(root, withGold = false) {
  const result = [];
  for (const [subset, { ids }] of Object.entries(sources)) {
    const rows = await publishedRows(root, subset);
    const ranked = ids.map(id => ({ id, key: hash(['live-strength-v1', subset, id]) }))
      .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    for (const [rank, { id }] of ranked.entries()) {
      const row = rows[id];
      const item = { subset, id, start: rank % 2, conversation: row.input, candidates: [row.output_1, row.output_2].map(choice) };
      if (withGold) { assert.ok([1, 2].includes(row.label)); item.gold = row.label - 1; }
      result.push(item);
    }
  }
  assert.equal(new Set(result.map(r => hash([r.conversation, r.candidates]))).size, result.length);
  return result;
}

export function nativeRequest(body) {
  assert.equal(body.response_format?.type, 'json_schema');
  const schema = body.response_format.json_schema.schema;
  return { model: body.model, messages: body.messages, stream: false, format: schema, think: false,
    options: { temperature: 0, seed: 20261221, num_ctx: 4096, num_predict: 48 }, keep_alive: '30s' };
}

export const smoke = { subset: 'Smoke', id: 0, start: 0, conversation: 'Reply with exactly the word Monday.',
  candidates: [choice('Monday'), choice('Friday')] };
