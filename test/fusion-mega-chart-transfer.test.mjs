import assert from 'node:assert/strict';
import test from 'node:test';
import { prefixSplit, replay } from '../benchmarks/fusion/fixtures/mega-chart-transfer/replay.mjs';

test('holds task tails in source order and purges any shared image across tasks', () => {
  const row = (task, index, ...images) => ({ task, index, images });
  const a = row('a', 0, 'one', 'overlap'), b = row('a', 1, 'two'), c = row('a', 2, 'three');
  const d = row('b', 0, 'four'), e = row('b', 1, 'five', 'overlap');
  assert.deepEqual(prefixSplit([c, a, b, e, d]), { train: [b, d], held: [c, e], beforePurge: 3 });
});

test('native fitting and fixed comparison preserve partial credit on held cases', () => {
  const target = Array.from({ length: 5 }, (_, index) => ({
    task: 'a', index, images: [String(index)], domain: 'a', intent: 'estimate', field: null,
    scores: { first: index === 0 ? 1 : 0, second: 0.8 },
  }));
  const result = replay({ models: ['first', 'second'], calibration: [], target });
  assert.equal(result.tail.arms.native.micro, 0.8);
  assert.equal(result.tail.arms.perfect.micro, 0);
  assert.equal(result.tail.bestFixed, 'second');
  assert.equal(result.source.covered, 0);
  assert.equal(result.domain.covered, 0);
});

test('an unseen intent uses the global fallback fitted with that arm’s own objective', () => {
  const row = (task, index, scores) => ({ task, index, domain: task, intent: task, images: [task + index], field: null, scores });
  const result = replay({ models: ['a', 'b'], calibration: [], target: [
    row('one', 0, { a: 1, b: 0.8 }), row('one', 1, { a: 0, b: 0.8 }),
    row('two', 0, { a: 1, b: 0.8 }), row('two', 1, { a: 0, b: 0.8 }),
  ] });
  assert.deepEqual(result.domain.arms.native.calls, { b: 4 });
  assert.deepEqual(result.domain.arms.perfect.calls, { a: 4 });
});
