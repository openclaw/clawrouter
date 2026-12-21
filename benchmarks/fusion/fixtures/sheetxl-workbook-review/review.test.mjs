import assert from 'node:assert/strict';
import test from 'node:test';
import { verdict } from './review.mjs';

test('only a completed, grounded single-cell review raises a flag', () => {
  const packet = { shown_targets: [{ sheet: 'first', cell: 'A1' }] };
  const reply = (cell, done='stop') => ({text: JSON.stringify({verdict:'review',cell,evidence:'source disagrees'}), done});
  assert.equal(verdict(reply('a1'),packet).cell,'A1');
  assert.equal(verdict(reply('A2'),packet).verdict,'unavailable');
  assert.equal(verdict(reply('A1','length'),packet).verdict,'unavailable');
  assert.equal(verdict(reply('A1'),{shown_targets:[...packet.shown_targets,{sheet:'second',cell:'A1'}]}).verdict,'unavailable');
  assert.equal(verdict({text:'null',done:'stop'},packet).verdict,'unavailable');
});
