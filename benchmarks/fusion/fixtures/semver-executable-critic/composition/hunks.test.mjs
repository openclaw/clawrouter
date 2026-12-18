import assert from 'node:assert/strict';
import test from 'node:test';
import {singleHunks} from './replay.mjs';

test('each candidate changes exactly one contiguous region and preserves line endings', () => {
  const base = 'one\r\nold\r\nkeep\r\nend';
  const donor = 'start\r\none\r\nnew\r\nkeep\r\n';
  assert.deepEqual([...singleHunks(base, donor)], [
    {startLine: 1, removed: 0, added: 1, source: 'start\r\n' + base},
    {startLine: 2, removed: 1, added: 1, source: 'one\r\nnew\r\nkeep\r\nend'},
    {startLine: 4, removed: 1, added: 0, source: 'one\r\nold\r\nkeep\r\n'},
  ]);
  assert.deepEqual([...singleHunks(base, base)], []);
});
