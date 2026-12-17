import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const load = async p => (await import(pathToFileURL(path.join(root, p)))).default;
const [axios, buildURL, Params, toFormData, toURLEncodedForm] = await Promise.all([
  load('index.js'), load('lib/helpers/buildURL.js'), load('lib/helpers/AxiosURLSearchParams.js'),
  load('lib/helpers/toFormData.js'), load('lib/helpers/toURLEncodedForm.js')
]);
const collector = () => ({pairs: [], append(key, value) { this.pairs.push([key, value]); }});
test('explicit null query becomes a bare key', () => {
  assert.equal(buildURL('/endpoint', {flag: null}), '/endpoint?flag');
});
test('null undefined empty false and zero remain distinct in query strings', () => {
  assert.equal(buildURL('/endpoint', {a: null, gone: undefined, b: null, empty: '', no: false, zero: 0}), '/endpoint?a&b&empty=&no=false&zero=0');
});
test('query nulls append after existing parameters and remove fragments', () => {
  assert.equal(buildURL('/endpoint?x=1#fragment', {flag: null}), '/endpoint?x=1&flag');
});
test('Params exposes null as bare key without losing empty strings', () => {
  assert.equal(new Params({flag: null, empty: ''}).toString(), 'flag&empty=');
});
test('query visitor can replace ordinary parameter values', () => {
  const calls = [];
  const url = buildURL('/endpoint', {a: 1, b: 2}, {visitor(value, key) {
    calls.push([key, value]); this.append('custom_' + key, value * 2); return false;
  }});
  assert.equal(url, '/endpoint?custom_a=2&custom_b=4');
  assert.deepEqual(calls, [['a', 1], ['b', 2]]);
});
test('custom full serializer receives original params and options', () => {
  const params = {flag: null}; let seen;
  const options = {serialize(value, config) { seen = [value, config]; return 'custom'; }};
  assert.equal(buildURL('/endpoint', params, options), '/endpoint?custom');
  assert.equal(seen[0], params); assert.equal(seen[1], options);
});
test('custom encoder handles a null parameter name only', () => {
  const calls = [];
  assert.equal(buildURL('/endpoint', {'a b': null}, {encode(value) {calls.push(value); return encodeURIComponent(value);}}), '/endpoint?a%20b');
  assert.deepEqual(calls, ['a b']);
});
test('static and standalone form conversion return the provided target', () => {
  const a = collector(), b = collector();
  assert.equal(axios.toFormData({a: '1'}, a), a);
  assert.equal(toFormData({a: '1'}, b), b); assert.deepEqual(a.pairs, b.pairs);
});
test('form conversion remains independent of call receiver', () => {
  const target = collector(); const unrelated = {toFormData};
  unrelated.toFormData({x: 2}, target); assert.deepEqual(target.pairs, [['x', 2]]);
});
test('form visitor has target receiver and can delegate to default visitor', () => {
  const target = collector(); const calls = [];
  toFormData({a: 2, obj: {b: 3}}, target, {visitor(value, key, chain, helpers) {
    assert.equal(this, target); calls.push(key); return helpers.defaultVisitor.call(this, value, key, chain);
  }});
  assert.deepEqual(target.pairs, [['a', 2], ['obj[b]', 3]]); assert.deepEqual(calls, ['a', 'obj', 'b']);
});
test('form null and undefined entries preserve omission behavior', () => {
  const target = collector(); toFormData({a: null, b: undefined, c: ''}, target);
  assert.deepEqual(target.pairs, [['c', '']]);
});
test('form array index and nested key options remain supported', () => {
  const target = collector(); toFormData({items: ['a', 'b'], obj: {x: 'y'}}, target, {indexes: true, dots: true});
  assert.deepEqual(target.pairs, [['items.0', 'a'], ['items.1', 'b'], ['obj.x', 'y']]);
});
test('query scalar array and date serialization remains compatible', () => {
  assert.equal(buildURL('/endpoint', {items: ['a', 'b'], obj: {x: 'y'}, date: new Date('2020-01-02T03:04:05.000Z')}), '/endpoint?items[]=a&items[]=b&obj[x]=y&date=2020-01-02T03:04:05.000Z');
});
test('form conversion detects circular references', () => {
  const value = {}; value.self = value;
  assert.throws(() => toFormData(value, collector()), /Circular reference/);
});
test('serialization does not mutate caller params or arrays', () => {
  const values = ['a', 'b']; const params = {flag: null, values}; const before = structuredClone(params);
  buildURL('/endpoint', params); assert.deepEqual(params, before); assert.equal(params.values, values);
});
test('URL-encoded form preserves binary conversion and custom visitor', () => {
  const encoded = toURLEncodedForm({data: Buffer.from('hi')}); assert.equal(encoded.toString(), 'data=aGk%3D');
  const custom = toURLEncodedForm({a: 2}, {visitor(value, key) {this.append(key, value * 3); return false;}});
  assert.equal(custom.toString(), 'a=6');
});
