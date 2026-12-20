import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createExampleRetriever } from '../scripts/fusion-translation-memory.mjs';
import { boundedAdviserHistory, pairedAdviserHistory } from '../shared/fusion-context.ts';
import { translationPanelRequest, translationRequest } from '../scripts/fusion-terminology.mjs';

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
    const panel = JSON.parse(execFileSync(process.execPath, [cli, 'panel-request', path], { encoding: 'utf8' }));
    assert.deepEqual(panel, { body: request, headers: { 'x-clawrouter-fusion-examples': '0' } });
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

test('ordered history can include nonmatching sources and preserves text, repeated pairs and order', () => {
  const pool = [examples[2], examples[0], examples[0]];
  const result = translationRequest({ ...input, examples: pool, exampleMode: 'history' });
  assert.deepEqual(result.messages.slice(1, -1).map(m => m.content), pool.flatMap(e => [e.source, e.target]));
  assert.equal(result.messages.at(-1).content, input.source);
});

test('history limits skip whole pairs and count Unicode code points on both sides', () => {
  const pool = [{ source: '🔎', target: 'é' }, { source: 'long', target: 'long' }, { source: 'X', target: 'Y' }];
  const request = extra => translationRequest({ ...input, exampleMode: 'history', examples: pool, ...extra });
  assert.deepEqual(request({ historyCharacterBudget: 4 }).messages.slice(1, -1).map(m => m.content), ['🔎', 'é', 'X', 'Y']);
  assert.deepEqual(request({ historyCharacterBudget: 4, maxExamples: 1 }).messages.slice(1, -1).map(m => m.content), ['🔎', 'é']);
  assert.deepEqual(request({ historyCharacterBudget: 0 }), translationRequest(input));
  assert.throws(() => request({ historyCharacterBudget: null }), /nonnegative integer/);
  assert.throws(() => request({ maxExamples: -1 }), /nonnegative integer/);
  assert.throws(() => request({ exampleMode: 'unknown' }), /retrieve.*history/);
  assert.throws(() => request({ exampleMode: 'retrieve', historyCharacterBudget: 1 }), /history mode/);
});

test('a large first example cannot displace a complete later pair that fits the default history budget', () => {
  const full = { source: '🔎'.repeat(79_999), target: 'X' };
  const oversized = { source: full.source, target: 'XY' };
  const request = translationRequest({ ...input, examples: [oversized, full], exampleMode: 'history' });
  assert.deepEqual(request.messages.slice(1, -1).map(m => m.content), [full.source, full.target]);
});

test('relevant history admits matching Han phrases and presents the chosen pairs in their original order', () => {
  const pool = [
    { source: '滑雪', target: 'ski' },
    { source: '金融市場', target: 'market' },
    { source: '金融市場利率', target: 'rates' },
  ];
  const base = { ...input, source: '金融市場利率走勢', examples: pool, exampleMode: 'relevant-history' };
  const result = translationRequest({ ...base, maxExamples: 2 });
  assert.deepEqual(result.messages.slice(1, -1).map(m => m.content), ['金融市場', 'market', '金融市場利率', 'rates']);
  assert.deepEqual(translationRequest(base).messages.slice(1, -1).map(m => m.content), pool.flatMap(e => [e.source, e.target]));
});

test('relevant history respects the pair budget and uses file order for tied or unseen query terms', () => {
  const pool = [{ source: 'test', target: 'long'.repeat(100) }, { source: 'alpha', target: 'A' }, { source: 'beta', target: 'B' }];
  const run = (source, budget, maxExamples = 1) => translationRequest({
    ...input, source, examples: pool, exampleMode: 'relevant-history', historyCharacterBudget: budget, maxExamples,
  }).messages.slice(1, -1).map(m => m.content);
  assert.deepEqual(run('beta', 8), ['beta', 'B']);
  assert.deepEqual(run('unknown', 8), ['alpha', 'A']);
  assert.deepEqual(run('alpha beta', 11), ['alpha', 'A']);
  assert.deepEqual(run('beta', 4), []);
  assert.deepEqual(run('beta', 8, 0), []);
});

test('an oversized target leaves its source contribution to inverse document frequency intact', () => {
  const examples = [{ source: 'alpha', target: 'x' }, { source: 'beta', target: 'x' }, { source: 'alpha', target: 'x'.repeat(100) }];
  const result = translationRequest({ ...input, source: 'alpha beta', examples, historyCharacterBudget: 10,
    maxExamples: 1, exampleMode: 'relevant-history' });
  assert.equal(result.messages[1].content, 'beta');
});

test('equivalent source frequency vectors keep input order even when words appear in different orders', () => {
  const examples = ['a b c', 'a c b', 'a', 'a', 'b'].map(source => ({ source, target: 'x' }));
  const result = translationRequest({ ...input, source: 'a b c', examples, maxExamples: 1, exampleMode: 'relevant-history' });
  assert.equal(result.messages[1].content, 'a b c');
});

test('the adviser allowance reserves instructions, glossary and final source before complete example pairs', () => {
  const fixed = { ...input, source: 'Viewer 🔎', glossary: [{ source: 'Viewer', target: 'Lecteur' }] };
  const bare = translationRequest(fixed);
  const mandatory = bare.messages.reduce((sum, m) => sum + m.content.length, 2);
  const examples = [{ source: 'Viewer', target: '🔎'.repeat(40) }, { source: 'Viewer menu', target: 'Menu 🔎' }];
  const fit = examples[1].source.length + examples[1].target.length;
  for (const exampleMode of ['retrieve', 'history', 'relevant-history']) {
    const request = translationRequest({ ...fixed, examples, exampleMode, adviserMaxInputChars: mandatory + fit });
    assert.deepEqual(request.messages.slice(1, -1).map(m => m.content), [examples[1].source, examples[1].target]);
    assert.deepEqual(boundedAdviserHistory(request.messages, mandatory + fit), request.messages);
    assert.deepEqual(translationRequest({ ...fixed, examples, exampleMode, adviserMaxInputChars: mandatory + fit - 1 }), bare);
    assert.deepEqual(translationRequest({ ...fixed, examples, exampleMode, adviserMaxInputChars: mandatory }), bare);
  }
  assert.throws(() => translationRequest({ ...fixed, adviserMaxInputChars: mandatory - 1 }), /exceed adviserMaxInputChars/);
  for (const exampleMode of ['retrieve', 'history', 'relevant-history']) {
    assert.throws(() => translationRequest({ ...fixed, exampleMode, adviserMaxInputChars: 220_000 }), /Worker maximum/);
  }
  for (const invalid of [null, -1, 3.5, '24000']) {
    assert.throws(() => translationRequest({ ...fixed, adviserMaxInputChars: invalid }), /nonnegative integer/);
  }
});

test('the source ranking still matters when only the adviser budget is binding', () => {
  const fixed = { ...input, source: 'blue' };
  const mandatory = translationRequest(fixed).messages.reduce((n, m) => n + m.content.length, 2);
  const examples = [{ source: 'snow', target: 'A' }, { source: 'blue', target: 'B' }];
  const request = translationRequest({ ...fixed, examples, exampleMode: 'relevant-history',
    historyCharacterBudget: 100, adviserMaxInputChars: mandatory + 5 });
  assert.equal(request.messages[1].content, 'blue');
  assert.deepEqual(translationRequest({ ...fixed, examples, exampleMode: 'relevant-history',
    historyCharacterBudget: 4, adviserMaxInputChars: mandatory + 100 }), translationRequest(fixed));
});

test('ranked panel requests keep the original translator messages and rank only their example sources', () => {
  const data = { ...input, exampleMode: 'history', examples: [
    { source: 'Sans rapport', target: 'Écran noir!' }, ...examples,
  ], maxExamples: 3 };
  const { body, headers } = translationPanelRequest(data);
  assert.deepEqual(body, translationRequest(data));
  const priority = headers['x-clawrouter-fusion-examples'].split(',').map(Number);
  assert.deepEqual(priority.toSorted((a, b) => a - b), [0, 1, 2]);
  assert.equal(priority[0], 1);
  assert.equal(translationPanelRequest({ ...input, examples: [] }).headers['x-clawrouter-fusion-examples'], 'recent');
});

test('pair priority chooses complete turns at a UTF-16 boundary and preserves caller order', () => {
  const msg = (role, content) => ({ role, content });
  const system = msg('system', 's'), task = msg('user', '🦊');
  const a = [msg('user', 'a'), msg('assistant', '🍎')];
  const b = [msg('user', 'b'), msg('assistant', 'B')];
  const c = [msg('user', 'c'), msg('assistant', 'C')];
  const messages = [system, ...a, ...b, ...c, task];
  const pack = (limit, priority) => pairedAdviserHistory(messages, limit, priority);
  assert.deepEqual(pack(10, '2, 0'), { messages: [system, ...a, ...c, task] });
  assert.deepEqual(pack(9, '0,2,1'), { messages: [system, ...a, task] });
  assert.deepEqual(pack(9, 'recent'), { messages: [system, ...b, ...c, task] });
  assert.deepEqual(pack(7, '0,1'), { messages: [system, ...b, task] });
  assert.deepEqual(pack(5, 'recent'), { messages: [system, task] });
  assert.deepEqual(pack(4, 'recent'), { skip: 'input_limit' });
  assert.ok(pack(4, '4').error);
  for (const value of ['', '0,', '1,1', '3', '-1', '00', '1.0', '1e0', '1 0']) assert.ok(pack(99, value).error);
  for (const invalid of [[system, ...a, { ...task, name: 'extra' }], [system, ...a, { ...task, content: [] }],
    [system, ...a, { ...task, content: ' ' }], [system, ...b.toReversed(), task], [task], []]) {
    assert.ok(pairedAdviserHistory(invalid, 100, 'recent').error);
  }
});

test('ordinary retrieval matches Han terms inside longer strings without splitting other words', () => {
  const examples = [
    { source: '利率保持穩定', target: 'interest rates remain stable' },
    { source: '貨幣供應增長', target: 'money supply grows' },
    { source: 'interestingly', target: 'unrelated' },
  ];
  const retrieve = createExampleRetriever(examples);
  assert.deepEqual(retrieve('本月貨幣供應上升'), [examples[1]]);
  assert.deepEqual(retrieve('interest'), []);
  const request = translationRequest({
    model: 'translator', from: 'Chinese', to: 'English', product: 'reports',
    source: '本月貨幣供應上升', glossary: [], examples,
  });
  assert.deepEqual(request.messages.slice(1, -1).map(message => message.content),
    [examples[1].source, examples[1].target]);
});
