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
