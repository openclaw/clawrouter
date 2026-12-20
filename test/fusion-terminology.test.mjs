import assert from 'node:assert/strict';
import test from 'node:test';
import { checkTranslation, translationRequest } from '../scripts/fusion-terminology.mjs';

const input = {
  model: 'translator', product: 'Example', from: 'English', to: 'French',
  source: 'Open the Reading List.',
  glossary: [
    { source: 'Reading List', target: 'liste de lecture' },
    { source: 'Editor', target: 'éditeur' },
  ],
};

test('includes only terms applicable to the source and preserves the original string', () => {
  const request = translationRequest(input);
  assert.equal(request.model, input.model);
  assert.equal(request.messages[1].content, 'Example glossary: Reading List = liste de lecture\n\nOpen the Reading List.');
  assert.equal(translationRequest({ ...input, glossary: [] }).messages[1].content, input.source);
  assert.deepEqual(checkTranslation(input, 'Ouvrir la liste de lecture.'), { applicable: 1, matched: 1, missing: [] });
  assert.deepEqual(checkTranslation(input, 'Ouvrir la liste.'), { applicable: 1, matched: 0, missing: ['liste de lecture'] });
});

test('matches case and canonical accents but respects word boundaries and literal punctuation', () => {
  const example = { ...input, source: 'Écran C++', glossary: [
    { source: 'écran', target: 'écran' }, { source: 'C++', target: 'C++' }, { source: 'cran', target: 'cran' },
  ] };
  assert.deepEqual(checkTranslation(example, 'E\u0301cran Cxx'), { applicable: 2, matched: 1, missing: ['C++'] });
  assert.deepEqual(checkTranslation(example, 'écrans C++'), { applicable: 2, matched: 1, missing: ['écran'] });
  assert.equal(checkTranslation({ ...input, source: 'Nothing applicable' }, 'texte').applicable, 0);
});

test('rejects conflicting translations and collapses exact duplicates', () => {
  const entry = input.glossary[0];
  assert.equal(checkTranslation({ ...input, glossary: [entry, entry] }, '').applicable, 1);
  assert.throws(() => translationRequest({ ...input, glossary: [entry, { ...entry, target: 'other' }] }), /conflict/i);
  assert.throws(() => translationRequest({ ...input, glossary: [{}] }), /source and target/i);
});
