import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translationRequest } from '../../../../scripts/fusion-terminology.mjs';

const { examples, documents } = JSON.parse(readFileSync(0, 'utf8'));
const expected = examples.flatMap(({ source, target }) => [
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
const characters = examples.reduce((sum, e) => sum + Array.from(e.source).length + Array.from(e.target).length, 0);
process.stdout.write(JSON.stringify({ documents: documents.length, pairs: examples.length, characters }));
