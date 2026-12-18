import assert from 'node:assert/strict';
import test from 'node:test';
import {hiddenCases, qualify} from './panel.mjs';

test('qualification preserves the first well-formed claim on each input, including incorrect claims', () => {
  const row = {format:'%s%s', values:['a', 'b'], indirect:false, expected:'different'};
  assert.deepEqual(qualify('format', [row, {...row,expected:'ab'}, {...row,values:[{}]}]), [row]);
  assert.equal(hiddenCases('format').length, 576);
  assert.equal(hiddenCases('merge').length, 72);
});
