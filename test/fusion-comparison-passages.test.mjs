import assert from 'node:assert/strict';
import test from 'node:test';
import { selectComparisonPassages } from '../scripts/fusion-comparison-passages.mjs';

const input = {
  subjects: ['camera', 'lens', 'flash'],
  rankings: [['camera-1', 'camera-2', 'flash-1'], ['camera-1', 'lens-1']],
  passageSubjects: { 'camera-1': 'camera', 'camera-2': 'camera', 'lens-1': 'lens', 'flash-1': 'flash' },
  limit: 3,
};

test('recovers a subject lost when duplicate-rich worker rankings are interleaved', () => {
  assert.deepEqual(selectComparisonPassages(input), {
    roundRobin: ['camera-1', 'camera-2', 'lens-1'],
    selected: ['camera-1', 'lens-1', 'flash-1'],
    missingSubjects: [],
  });
});

test('keeps original rank, including unlabelled passages, when the prefix covers the subjects', () => {
  const result = selectComparisonPassages({
    ...input, rankings: [[], ['context', 'lens-1'], ['camera-1', 'flash-1']], limit: 4,
  });
  assert.deepEqual(result.selected, ['context', 'camera-1', 'lens-1', 'flash-1']);
  assert.deepEqual(result.selected, result.roundRobin);
});

test('with too few slots, keeps the earliest distinct subjects and reports the missing ones', () => {
  const result = selectComparisonPassages({ ...input, subjects: ['flash', 'lens', 'camera'], limit: 2 });
  assert.deepEqual(result.selected, ['camera-1', 'lens-1']);
  assert.deepEqual(result.missingSubjects, ['flash']);
});

test('does not create evidence for subjects absent from the rankings', () => {
  const result = selectComparisonPassages({ ...input, rankings: [[], ['context', 'camera-1', 'context']] });
  assert.deepEqual(result.selected, ['context', 'camera-1']);
  assert.deepEqual(result.missingSubjects, ['lens', 'flash']);
});

test('rejects malformed inputs and treats IDs as literal strings', () => {
  for (const override of [{ limit: 0 }, { rankings: [['']] }, { subjects: ['camera', 'camera'] },
    { rankings: [Array(2)] }, { rankings: Array(1) }, { subjects: Array(1) },
    { passageSubjects: new Map([['camera-1', 'camera']]) }, { passageSubjects: { bad: 'unrequested' } }]) {
    assert.throws(() => selectComparisonPassages({ ...input, ...override }), TypeError);
  }
  assert.deepEqual(selectComparisonPassages({
    subjects: ['x'], rankings: [['__proto__', 'constructor']], passageSubjects: {}, limit: 2,
  }).missingSubjects, ['x']);
});
