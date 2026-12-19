import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { preservesNamedPlaceholders as preserves, selectPlaceholderTranslation as select }
  from '../scripts/fusion-placeholder-fallback.mjs';

test('names are case-sensitive multisets, independent of presentation order', () => {
  const source = '{{start}} {{count}} {{count}}';
  assert.equal(preserves(source, '{{count}}/{{start}}/{{count}}'), true);
  for (const candidate of ['{{start}}{{count}}', '{{Start}}{{count}}{{count}}',
    '{{start}}{{count}}{{count}}{{other}}', '{{start}} {{count}} {{broken', '', null]) {
    assert.equal(preserves(source, candidate), false);
  }
  assert.equal(preserves('{{__proto__}} {{_0}}', '{{_0}} {{__proto__}}'), true);
});

test('the narrow contract abstains on unsupported sources', async () => {
  for (const source of ['plain text', '{x}', '{{}}', '{{ spaced }}', '{{name.path}}',
    '{{x}}{{{y}}}', '\\{{x}}', '$' + '{{x}}', '{{name}} {fragment']) {
    assert.equal(preserves(source, 'draft'), null);
    assert.deepEqual(await select(source, 'draft', assert.fail),
      { text: 'draft', selected: 'first', peerRequested: false });
  }
});

test('valid drafts skip the peer; invalid drafts can recover once', async () => {
  const source = 'Send to {{name}}';
  assert.deepEqual(await select(source, '{{name}}!', assert.fail),
    { text: '{{name}}!', selected: 'first', peerRequested: false });
  let calls = 0;
  const peer = await select(source, 'Send', () => { calls++; return '{{name}}'; });
  assert.equal(calls, 1);
  assert.deepEqual(peer, { text: '{{name}}', selected: 'peer', peerRequested: true });
});

test('an unusable peer keeps the original; a provider exception stays observable', async () => {
  for (const peer of [null, '', '{{unknown}}']) {
    assert.deepEqual(await select('{{tag}}', 'original', () => peer),
      { text: 'original', selected: 'first', peerRequested: true });
  }
  await assert.rejects(select('{{tag}}', 'original', () => { throw Error('cancelled'); }), /cancelled/);
  await assert.rejects(select('{{tag}}', ' ', assert.fail), /first translation/);
});

test('CLI accepts UTF-8 JSON through stdin', () => {
  const file = new URL('../scripts/fusion-placeholder-fallback.mjs', import.meta.url);
  const result = spawnSync(process.execPath, [file.pathname, 'select', '-'], {
    encoding: 'utf8', input: JSON.stringify({ source: '{{n}}', first: 'missing', peer: 'café {{n}}' }),
  });
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { text: 'café {{n}}', selected: 'peer', peerRequested: true });
});
