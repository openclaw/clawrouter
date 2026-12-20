import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translationRequest } from '../../../../scripts/fusion-terminology.mjs';

const { documents, examples } = JSON.parse(readFileSync(0, 'utf8'));
const ids = new Map(examples.map((e, i) => [JSON.stringify([e.source, e.target]), i]));
assert.equal(ids.size, examples.length);
const choices = documents.map(source => {
  const plan = {};
  for (const exampleMode of ['history', 'relevant-history']) {
    const request = translationRequest({ source, examples, exampleMode, glossary: [],
      model: 'translator', product: 'example', from: 'Chinese', to: 'English' });
    assert.deepEqual(request.messages.at(-1), { role: 'user', content: source });
    const selected = [];
    for (let i = 1; i < request.messages.length - 1; i += 2) {
      const id = ids.get(JSON.stringify([request.messages[i].content, request.messages[i + 1].content]));
      assert.ok(Number.isInteger(id) && (!selected.length || id > selected.at(-1)));
      selected.push(id);
    }
    plan[exampleMode] = selected;
  }
  return plan;
});
process.stdout.write(JSON.stringify(choices));
