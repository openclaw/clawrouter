import assert from 'node:assert/strict';
import test from 'node:test';
import { compareDataUrlHeaders, observeDataUrlHeader } from '../scripts/fusion-data-url-diagnostic.mjs';

test('Fetch retains distinct plus spellings in MIME parameters', async () => {
  const result = await compareDataUrlHeaders('image/png;name=a+z', 'image/png;name=a%2Bz');
  assert.equal(result.payloadEqual, true);
  assert.equal(result.mimeEqual, false);
  assert.equal(result.fragmentFree, true);
  assert.deepEqual(result.actual.parameters, [['name', 'a+z']]);
  assert.deepEqual(result.expected.parameters, [['name', 'a%2Bz']]);
});

test('MIME parameter order does not change observed semantics', async () => {
  const result = await compareDataUrlHeaders('image/png;name=a;charset=UTF-8', 'image/png;charset=UTF-8;name=a');
  assert.equal(result.mimeEqual, true);
  assert.equal(result.payloadEqual, true);
});

test('raw fragment delimiter prevents fixture loading', async () => {
  const result = await compareDataUrlHeaders('image/x#custom', 'image/x%23custom');
  assert.equal(result.actual.loaded, false);
  assert.equal(result.expected.loaded, true);
  assert.equal(result.fragmentFree, false);
  assert.equal(result.payloadEqual, false);
  assert.deepEqual(result.expected.bytes, [0]);
});

test('diagnostic rejects malformed input and observes changed payloads', async () => {
  for (const input of ['', null, 'image/png\r\nX: y', 'a'.repeat(4097)]) {
    await assert.rejects(observeDataUrlHeader(input));
  }
  const result = await compareDataUrlHeaders('text/plain,extra', 'text/plain');
  assert.equal(result.payloadEqual, false);
});
