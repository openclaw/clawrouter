import assert from 'node:assert/strict';
import test from 'node:test';
import { checkTranslation, selectTranslation, translationPanelRequest, translationRequest } from '../scripts/fusion-terminology.mjs';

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

test('accepts any approved form and requests a peer only when terms are missing', () => {
  const example = { ...input, glossary: [{ source: 'Reading List', targets: ['liste', 'sélection'] }] };
  assert.equal(checkTranslation(example, 'Ouvrir la sélection').matched, 1);
  assert.match(translationRequest(example).messages[1].content, /liste OR sélection/);
  assert.deepEqual(selectTranslation(example, 'Ouvrir la sélection'), {
    applicable: 1, firstMatched: 1, requestPeer: false, selected: 'first',
  });
  assert.equal(selectTranslation(example, 'ouvrir').requestPeer, true);
  assert.equal(selectTranslation(example, 'ouvrir', 'ouvrir la liste').selected, 'peer');
  assert.equal(selectTranslation(example, 'liste', 'sélection').selected, 'first');
  assert.throws(() => translationRequest({ ...input, glossary: [{ ...example.glossary[0], target: 'liste' }] }));
});

test('handles overlapping target labels without trading one covered source term for two', () => {
  const example = { source: 'one two three', glossary: [
    { source: 'one', target: 'A' }, { source: 'two', target: 'B' }, { source: 'three', target: 'B' },
  ] };
  assert.equal(selectTranslation(example, 'A', 'B').selected, 'first');
  assert.equal(selectTranslation(example, 'A', 'A B').selected, 'peer');
  assert.equal(selectTranslation({ ...example, source: 'four' }, '').requestPeer, false);
});

test('document requests preserve the paragraph task and charge the selected instruction to the adviser budget', () => {
  const source = 'The Reading List holds 12 items.\n\nOpen it to view <i>all</i> items.';
  const data = { ...input, source, textType: 'document', examples: [{ source: 'The Reading List', target: 'La liste de lecture' }] };
  const request = translationRequest(data);
  assert.equal(request.messages[0].content, 'Translate Example documents from English into French. Preserve paragraph breaks, numerical values and markup. Output only the translated text.');
  assert.equal(request.messages.at(-1).content, 'Example glossary: Reading List = liste de lecture\n\n' + source);
  assert.deepEqual(translationPanelRequest(data).body, request);
  const exact = 2 + request.messages[0].content.length + request.messages.at(-1).content.length;
  assert.deepEqual(translationRequest({ ...data, adviserMaxInputChars: exact }).messages, [request.messages[0], request.messages.at(-1)]);
  assert.throws(() => translationRequest({ ...data, adviserMaxInputChars: exact - 1 }), /exceed/);
  assert.deepEqual(translationRequest({ ...input, textType: 'ui' }), translationRequest(input));
  assert.equal(translationRequest(input).messages[0].content, 'Translate Example user-interface text from English into French. Preserve HTML tags and attributes exactly. Output only the translated text.');
  for (const textType of [null, '', 'unknown']) assert.throws(() => translationRequest({ ...input, textType }), /textType/);
});
