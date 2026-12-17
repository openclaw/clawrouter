import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const load = async p => (await import(pathToFileURL(path.join(root, p)))).default;
const [utils, axios, NodeFormData] = await Promise.all([load('lib/utils.js'), load('index.js'), load('lib/platform/node/classes/FormData.js')]);
function mustNotStringify(value) {
  let calls = 0;
  value.toString = () => { calls++; throw new Error('unexpected stringification'); };
  return {value, calls: () => calls};
}
test('Buffer detection never stringifies binary data', () => {
  const item = mustNotStringify(Buffer.from([1, 2, 3]));
  assert.equal(Boolean(utils.isFormData(item.value)), false); assert.equal(item.calls(), 0);
});
test('typed arrays are not stringified during FormData detection', () => {
  const item = mustNotStringify(new Uint8Array([1, 2, 3]));
  assert.equal(Boolean(utils.isFormData(item.value)), false); assert.equal(item.calls(), 0);
});
test('array buffers are not stringified during FormData detection', () => {
  const item = mustNotStringify(new ArrayBuffer(3));
  assert.equal(Boolean(utils.isFormData(item.value)), false); assert.equal(item.calls(), 0);
});
test('plain objects without append are rejected without calling toString', () => {
  const item = mustNotStringify({a: 1});
  assert.equal(Boolean(utils.isFormData(item.value)), false); assert.equal(item.calls(), 0);
});
test('objects without append do not expose their toString getter', () => {
  let reads = 0;
  const value = Object.defineProperty({}, 'toString', {get() {reads++; throw new Error('unexpected getter');}});
  assert.equal(Boolean(utils.isFormData(value)), false); assert.equal(reads, 0);
});
test('a FormData string alone does not satisfy FormData detection', () => {
  assert.equal(Boolean(utils.isFormData({toString: () => '[object FormData]'})), false);
});
test('a FormData tag without append does not satisfy FormData detection', () => {
  assert.equal(Boolean(utils.isFormData({[Symbol.toStringTag]: 'FormData'})), false);
});
test('native FormData stays recognized', () => {
  assert.equal(Boolean(utils.isFormData(new FormData())), true);
});
test('Node form-data stays recognized', () => {
  const value = new NodeFormData(); value.append('name', 'value');
  assert.equal(Boolean(utils.isFormData(value)), true);
});
test('tagged append-capable FormData stays recognized', () => {
  assert.equal(Boolean(utils.isFormData({append() {}, [Symbol.toStringTag]: 'FormData'})), true);
});
test('legacy append-capable FormData stays recognized', () => {
  assert.equal(Boolean(utils.isFormData({append() {}, toString: () => '[object FormData]'})), true);
});
test('ordinary append-capable objects remain non-FormData', () => {
  assert.equal(Boolean(utils.isFormData({append() {}, toString: () => '[object Object]'})), false);
});
test('primitives and missing values remain non-FormData', () => {
  for (const value of [undefined, null, false, 0, 1, '', 'hello', Symbol('x')]) {
    assert.equal(Boolean(utils.isFormData(value)), false);
  }
});
test('Axios dispatch passes binary data through without stringification', async () => {
  const item = mustNotStringify(Buffer.from([1, 2, 3])); let received;
  const client = axios.create({adapter: async config => {received = config.data; return {status: 200, statusText: 'OK', headers: {}, data: 'done', config};}});
  const result = await client.put('/local', item.value, {headers: {'Content-Type': 'application/octet-stream'}});
  assert.equal(received, item.value); assert.equal(item.calls(), 0); assert.equal(result.data, 'done');
});
