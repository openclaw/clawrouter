import assert from 'node:assert/strict';
import test from 'node:test';
import { selectLocalizationCatalog as select } from '../scripts/fusion-localization-catalog.mjs';

const schema = JSON.stringify({ title: 'Title', badge: '{{n}} items', tail: 'Done' });
const front = '{"title":"titre","badge":"{{n}} objets",';
const peer = '{"tail":"terminé"}';

test('keeps a complete first response byte-for-byte and abstains on unsupported sources', async () => {
  const valid = '  ```json\r\n{"badge":"{{n}}","tail":"x","title":"y"}\r\n```\n';
  assert.equal((await select(schema, valid, assert.fail)).text, valid);
  for (const source of ['{}', '[]', '{"t":1}', '{"t":{"a":"b"}}', '{"k":"a","\\u006b":"b"}',
    '{"t":"{{x.y}}"}', '{"t":" "}', 'before {"t":"x"}', front]) {
    const result = await select(source, 'draft', assert.fail);
    assert.equal(result.valid, null);
    assert.equal(result.text, 'draft');
  }
});

test('combines by original key, preserves first values, and removes unrequested fields', async () => {
  const first = '{"badge":"dropped","other":"remove","title":"titre","tail":"fin"}';
  const value = await select(schema, first, keys => {
    assert.deepEqual(keys, ['badge']);
    keys.length = 0;
    return '{"badge":"{{n}}","title":"ignored"}';
  });
  assert.deepEqual(JSON.parse(value.text), { title: 'titre', badge: '{{n}}', tail: 'fin' });
  assert.deepEqual([value.firstUsable, value.peerUsed, value.peerRequested], [2, 1, true]);
  const projected = await select('{"k":"v"}', '{"extra":"x","k":"y"}', assert.fail);
  assert.equal(projected.text, '{"k":"y"}');
});

test('never exposes an incomplete catalog as a complete result', async () => {
  const bad = '{"badge":"missing","tail":"done"}';
  const result = await select(schema, bad, () => '{"badge":"{{n}}"}');
  assert.equal(result.valid, false);
  assert.equal(result.text, bad);
  assert.equal(result.peerUsed, 0);
  await assert.rejects(select(schema, bad, () => { throw Error('cancelled'); }), /cancelled/);
});

test('an empty first response requests the complete source key set once', async () => {
  const source = '{"k":"value"}';
  const recovered = await select(source, '  ', keys => {
    assert.deepEqual(keys, ['k']);
    return '{"k":"translated"}';
  });
  assert.equal(recovered.status, 'peer');
  const unresolved = await select(source, '', () => null);
  assert.equal(unresolved.valid, false);
  assert.equal(unresolved.text, '');
});

test('rejects interior errors, duplicate decoded keys, non-string values and prose', async () => {
  for (const after of ['"title":"duplicate', '"\\u0074itle":', '"bad":7', '"bad":{}', '"bad":"\\q',
    '"bad":"line\nbreak', '"bad":"line\n', '"bad" x', 'x', '}]', '} commentary']) {
    const result = await select(schema, front + after, () => peer);
    assert.equal(result.valid, false, JSON.stringify(after));
    assert.equal(result.firstUsable, 0);
  }
  const withSpecialKeys = '{"__proto__":"ok","constructor":"ok","0":"ok"}';
  assert.equal((await select(withSpecialKeys, withSpecialKeys, assert.fail)).valid, true);
});

test('accepts escapes and a whole valid peer and rejects shadowed non-string members', async () => {
  const valid = String.raw`{"k":"quote \" and slash \\ and }"}`;
  const source = '{"k":"value"}';
  const value = await select(source, 'prose', () => '{"k":"translated"}');
  assert.equal(value.status, 'peer');
  assert.equal(value.text, '{"k":"translated"}');
  const escapes = String.raw`{"k":"quote \" and slash \\"}`;
  assert.equal((await select(source, escapes, assert.fail)).text, escapes);
  for (const bad of [valid, '{"k":{},"k":"ok"}', '{"k":7,"k":"ok"}',
    '{"k":"a","\\u006b":"b"}', '{"k":"v",}', '{"k":"v"}\u00a0', '{"k":"v"} prose']) {
    assert.equal((await select(source, bad, () => null)).valid, false);
  }
});
