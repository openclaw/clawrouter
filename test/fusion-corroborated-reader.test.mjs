import assert from 'node:assert/strict';
import test from 'node:test';

import { readCorroborated } from '../scripts/fusion-corroborated-reader.mjs';

test('both call orders preserve the unconditional winner and its original response', async () => {
  for (const a of [null, 'x', 'y']) for (const b of [null, 'x', 'y']) for (const c of [null, 'x', 'y']) {
    const keys = [a, b, c];
    const values = keys.map((key, source) => ({ key, source, detail: 'original response ' + source }));
    const expected = b !== null && b === c && a !== b ? 1 : 0;
    for (const firstPeer of [1, 2]) {
      const called = [];
      const result = await readCorroborated({
        readers: values.map((value, i) => () => { called.push(i); return value; }),
        keyOf: value => value.key,
        firstPeer,
      });
      assert.equal(result.source, expected);
      assert.equal(result.value, values[expected]);
      const probe = keys[firstPeer];
      assert.deepEqual(called, probe === null || probe === a ? [0, firstPeer] : [0, firstPeer, 3 - firstPeer]);
      assert.deepEqual(result.observations.map(o => o.source), called);
    }
  }
});

test('validates the contract and propagates reader errors without dispatching more work', async () => {
  const unused = () => assert.fail('unexpected reader call');
  for (const override of [{ firstPeer: 0 }, { keyOf: null }, { readers: Array(3) }]) {
    await assert.rejects(readCorroborated({ readers: [unused, unused, unused], keyOf: () => 'x', ...override }), TypeError);
  }
  for (const invalid of [undefined, '', {}, 0]) {
    await assert.rejects(readCorroborated({ readers: [() => invalid, unused, unused], keyOf: x => x }), TypeError);
  }
  const error = new Error('reader unavailable');
  await assert.rejects(readCorroborated({ readers: [() => 'x', () => { throw error; }, unused], keyOf: x => x }), error);
});

test('a complete pair outranks the evidence score in either call order', async () => {
  for (const a of [null, 'a', 'b', 'c']) for (const b of [null, 'a', 'b', 'c']) for (const c of [null, 'a', 'b', 'c']) {
    const keys = [a, b, c];
    const majority = keys.find(key => key !== null && keys.filter(k => k === key).length >= 2);
    for (const scores of [[1, 0, 2], [-2, -1, -1], [0, 0, 0]]) for (const firstPeer of [1, 2]) {
      const values = keys.map((key, i) => ({ key, score: scores[i] }));
      const called = [];
      const scored = [];
      const result = await readCorroborated({
        readers: values.map((value, i) => () => { called.push(i); return value; }),
        keyOf: value => value.key,
        firstPeer,
        scoreUnmatched: value => { scored.push(value); return value.score; },
      });
      const expected = majority === undefined ? scores.indexOf(Math.max(...scores)) : keys.indexOf(majority);
      assert.equal(result.source, expected);
      assert.equal(result.value, values[expected]);
      assert.deepEqual(scored, majority === undefined ? values : []);
      assert.deepEqual(called, a !== null && a === keys[firstPeer] ? [0, firstPeer] : [0, firstPeer, 3 - firstPeer]);
      assert.deepEqual(result.observations.map(o => o.value), called.map(i => values[i]));
    }
  }
});

test('malformed scores never select a candidate', async () => {
  const unused = () => assert.fail('unexpected reader call');
  await assert.rejects(readCorroborated({ readers: [unused, unused, unused], keyOf: x => x, scoreUnmatched: 0 }), TypeError);
  for (const invalid of [NaN, Infinity, '1', null, Promise.resolve(NaN)]) {
    await assert.rejects(readCorroborated({
      readers: [() => 'a', () => 'b', () => 'c'], keyOf: x => x, scoreUnmatched: () => invalid,
    }), TypeError);
  }
});

test('awaits the evidence checks and propagates a rejected score', async () => {
  const options = { readers: [() => 'a', () => 'b', () => 'c'], keyOf: x => x };
  const result = await readCorroborated({ ...options, scoreUnmatched: async x => Number(x === 'b') });
  assert.equal(result.value, 'b');
  const error = new Error('evidence unavailable');
  await assert.rejects(readCorroborated({ ...options, scoreUnmatched: async () => { throw error; } }), error);
});

test('fixed-call scoring consults exactly the original readers for every key pattern and peer order', async () => {
  const labels = [null, 'a', 'b', 'c'];
  for (const a of labels) for (const b of labels) for (const c of labels) for (const firstPeer of [1, 2]) {
    const keys = [a, b, c];
    const observe = async options => {
      const called = [];
      const result = await readCorroborated({
        readers: keys.map((key, i) => () => { called.push(i); return { i, key }; }),
        keyOf: v => v.key, firstPeer, ...options,
      });
      return { called, result };
    };
    const baseline = await observe({});
    const fixed = await observe({ keepOnProbeAbstention: true, scoreUnmatched: v => v.i });
    assert.deepEqual(fixed.called, baseline.called);
    const hasMajority = keys.some(key => key !== null && keys.filter(k => k === key).length >= 2);
    const expected = baseline.called.length === 3 && !hasMajority ? 2 : baseline.result.source;
    assert.equal(fixed.result.source, expected);
  }
  const unused = () => assert.fail('unexpected reader call');
  await assert.rejects(readCorroborated({
    readers: [unused, unused, unused], keyOf: x => x, keepOnProbeAbstention: 'false',
  }), TypeError);
});
