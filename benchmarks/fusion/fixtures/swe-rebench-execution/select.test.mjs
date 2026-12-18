import assert from 'node:assert/strict';
import test from 'node:test';
import { choose, selectPanel } from './select.mjs';

const pair = status => [status, status];
const row = status => ({ preservation: pair('passed'), regression: pair(status) });
const parent = row('assertion_failed');
const good = row('passed');

test('a reproducible sole peer win can promote a peer', () => {
  assert.deepEqual(choose(parent, parent, good), { outcome: 'selected', selected: 'peer' });
  assert.deepEqual(choose(parent, good, parent), { outcome: 'selected', selected: 'primary' });
});

test('ties, incomplete evidence, a broken control and a vacuous probe retain the primary', () => {
  assert.equal(choose(parent, good, good).outcome, 'ambiguous');
  assert.equal(choose(parent, parent, { ...good, regression: ['passed', 'invalid'] }).outcome, 'invalid_comparison');
  assert.equal(choose(parent, parent, { ...good, preservation: pair('assertion_failed') }).outcome, 'preservation_unconfirmed');
  assert.equal(choose(good, parent, good).outcome, 'baseline_not_reproduced');
  assert.throws(() => choose(parent, parent, { ...good, regression: ['passed'] }));
  assert.throws(() => selectPanel([{ ...parent, issue: 'demo', model: 'parent', draw: null, patch: null }]), /incomplete/);
});

test('a peer needs an actual patch before it can be promoted', () => {
  const records = [{ ...parent, issue: 'demo', model: 'parent', draw: null, patch: null }];
  for (let draw = 0; draw < 5; draw++) {
    records.push({ ...parent, issue: 'demo', model: 'opus', draw, patch: 'b'.repeat(64) });
    records.push({ ...good, issue: 'demo', model: 'sol', draw, patch: 'null' });
  }
  const mixed = selectPanel(records).filter(choice => choice.arm === 'mixed');
  assert.equal(mixed.length, 5);
  assert.ok(mixed.every(choice => choice.outcome === 'missing_peer_patch' && choice.selected === 'primary'));
});
