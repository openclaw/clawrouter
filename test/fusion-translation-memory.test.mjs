import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createExampleRetriever } from '../scripts/fusion-translation-memory.mjs';
import { translationRequest } from '../scripts/fusion-terminology.mjs';

const examples = [
  { source: 'Écran noir', target: 'black screen' },
  { source: 'Écran blanc', target: 'white screen' },
  { source: 'Mode blanc rapide', target: 'fast white mode' },
];
const input = { model: 'translator', product: 'Example', from: 'French', to: 'English', source: 'Écran noir!', glossary: [] };

test('retrieves overlapping source examples, normalizes duplicates and breaks ties by input order', () => {
  const repeated = { source: 'E\u0301CRAN   noir', target: 'Black Screen' };
  const retrieve = createExampleRetriever([examples[0], repeated, ...examples.slice(1)]);
  assert.deepEqual(retrieve('Écran'), examples.slice(0, 2));
  assert.deepEqual(retrieve('NOIR, noir!'), [examples[0]]);
  assert.deepEqual(retrieve('E\u0301CRAN noir', 1), [examples[0]]);
  assert.deepEqual(retrieve('black screen'), []);
  assert.deepEqual(retrieve('écrans'), []);
  assert.deepEqual(retrieve('écran', 0), []);
  assert.deepEqual(createExampleRetriever([])('écran'), []);
});

test('rejects malformed examples and limits', () => {
  assert.throws(() => createExampleRetriever(null), /array/);
  assert.throws(() => createExampleRetriever([{ source: 'x', target: ' ' }]), /nonempty/);
  const retrieve = createExampleRetriever([]);
  for (const limit of [-1, 1.5, '2']) assert.throws(() => retrieve('x', limit), /integer/);
});

test('the request CLI inserts one complete pair and keeps the source and glossary in the final user turn', () => {
  const directory = mkdtempSync(join(tmpdir(), 'translation-example-'));
  try {
    const path = join(directory, 'input.json');
    const enriched = { ...input, glossary: [{ source: 'noir', target: 'black' }], examples, maxExamples: 1 };
    writeFileSync(path, JSON.stringify(enriched));
    const cli = fileURLToPath(new URL('../scripts/fusion-terminology.mjs', import.meta.url));
    const request = JSON.parse(execFileSync(process.execPath, [cli, 'request', path], { encoding: 'utf8' }));
    assert.deepEqual(request.messages.slice(1), [
      { role: 'user', content: 'Écran noir' }, { role: 'assistant', content: 'black screen' },
      { role: 'user', content: 'Example glossary: noir = black\n\nÉcran noir!' },
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an empty or unmatched pool and a zero limit produce the original request', () => {
  const baseline = translationRequest(input);
  assert.deepEqual(translationRequest({ ...input, examples: [] }), baseline);
  assert.deepEqual(translationRequest({ ...input, examples, maxExamples: 0 }), baseline);
  assert.deepEqual(translationRequest({ ...input, examples: [examples[2]] }), baseline);
  assert.deepEqual(translationRequest({ ...input, examples }).messages.map(m => m.role),
    ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
});
