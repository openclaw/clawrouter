import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { counterexampleFeedback } from '../scripts/fusion-counterexample-feedback.mjs';
const record = value => { const snapshot = JSON.stringify(value); return { snapshot,
  sha256: createHash('sha256').update(snapshot).digest('hex') }; };
const compare = (a, b, options = {}) => counterexampleFeedback({ id: 'case', baseline: record(a), candidate: record(b), ...options });

test('reports expected and observed values with escaped paths and missing-field identity', () => {
  const result = compare({ 'a/b~c': 'new', added: null }, { 'a/b~c': 'old', other: false });
  assert.equal(result.equal, false);
  assert.deepEqual(result.differences, [
    { path: '/a~1b~0c', expected: { present: true, value: 'new' }, observed: { present: true, value: 'old' } },
    { path: '/added', expected: { present: true, value: null }, observed: { present: false } },
    { path: '/other', expected: { present: false }, observed: { present: true, value: false } },
  ]);
  assert.equal(compare({ value: [] }, { value: null }).differences[0].path, '/value');
});

test('rejects tampered evidence and invalid limits', () => {
  const baseline = record({ value: 1 }), candidate = record({ value: 2 });
  assert.throws(() => counterexampleFeedback({ id: 'x', baseline: { ...baseline, snapshot: '{}' }, candidate }));
  for (const maxDifferences of [0, 17, 1.5]) assert.throws(() => compare(1, 2, { maxDifferences }));
  for (const maxBytes of [0, 2047, 16385]) assert.throws(() => compare(1, 2, { maxBytes }));
});

test('bounds diagnostics without treating truncated or differently encoded records as equal', () => {
  const value = Object.fromEntries(Array.from({ length: 100 }, (_, i) => ['key' + i, 'x'.repeat(300)]));
  const result = compare(value, { ...value, ...Object.fromEntries(Object.keys(value).map(key => [key, 'y'.repeat(300)])) },
    { maxBytes: 2048, maxDifferences: 16 });
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 2048);
  assert.equal(result.equal, false); assert.equal(result.truncated, true); assert.ok(result.differences.length > 0);
  const same = record({ x: 1 }), spaced = { snapshot: '{ "x": 1 }' };
  spaced.sha256 = createHash('sha256').update(spaced.snapshot).digest('hex');
  const encoded = counterexampleFeedback({ id: 'case', baseline: same, candidate: spaced });
  assert.equal(encoded.equal, false); assert.deepEqual(encoded.differences, []);
});

test('deep and long-path inputs remain bounded while equal hashes need no traversal', () => {
  const wrap = leaf => { let value = leaf; for (let i = 0; i < 80; i++) value = { next: value }; return value; };
  const deep = compare(wrap(1), wrap(2));
  assert.equal(deep.equal, false); assert.equal(deep.truncated, true);
  const equal = compare(wrap(1), wrap(1));
  assert.equal(equal.equal, true); assert.equal(equal.truncated, false);
  const key = '"'.repeat(600);
  const bounded = compare({ [key]: 1 }, { [key]: 2 }, { maxBytes: 2048 });
  assert.equal(bounded.equal, false); assert.equal(bounded.differences[0].pathTruncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= 2048);
});

test('deeply nested root and missing-field previews cannot overflow serialization', () => {
  const deep = '['.repeat(15000) + '0' + ']'.repeat(15000);
  const fromText = snapshot => ({ snapshot, sha256: createHash('sha256').update(snapshot).digest('hex') });
  for (const [baseline, candidate] of [[fromText(deep), record(null)], [fromText('{"deep":' + deep + '}'), record({})]]) {
    const result = counterexampleFeedback({ id: 'deep', baseline, candidate });
    assert.equal(result.equal, false);
    assert.equal(result.differences[0].expected.truncated, true);
    assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 8192);
  }
});

test('a runtime serialization depth error becomes a bounded preview', t => {
  const baseline = record([[[1]]]), candidate = record(null), stringify = JSON.stringify;
  t.mock.method(JSON, 'stringify', value => {
    if (Array.isArray(value)) throw new RangeError('serialization depth limit');
    return stringify(value);
  });
  const result = counterexampleFeedback({ id: 'depth-limit', baseline, candidate });
  assert.equal(result.equal, false);
  assert.equal(result.differences[0].expected.reason, 'preview-depth-limit');
  assert.ok(Buffer.byteLength(stringify(result)) <= 8192);
});
