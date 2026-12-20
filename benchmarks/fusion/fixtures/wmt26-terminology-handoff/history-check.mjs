import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translationRequest } from '../../../../scripts/fusion-terminology.mjs';

const { examples, documents } = JSON.parse(readFileSync(0, 'utf8'));
const selected = [];
let characters = 0;
for (const example of examples) {
  const size = Array.from(example.source).length + Array.from(example.target).length;
  if (characters + size <= 80_000) {
    selected.push(example);
    characters += size;
  }
}
const expected = selected.flatMap(({ source, target }) => [
  { role: 'user', content: source }, { role: 'assistant', content: target },
]);
for (const source of documents) {
  const { messages } = translationRequest({
    model: 'translator', product: 'example', from: 'source language', to: 'target language',
    source, glossary: [], examples, exampleMode: 'history',
  });
  assert.deepEqual(messages.slice(1, -1), expected);
  assert.deepEqual(messages.at(-1), { role: 'user', content: source });
}
process.stdout.write(JSON.stringify({ documents: documents.length, pairs: selected.length, characters }));
