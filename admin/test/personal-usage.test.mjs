import assert from 'node:assert/strict';
import test from 'node:test';
import { costCell, usageGroupLabel, usageKeyLabel } from '../src/personal-usage.ts';

test('cost presentation never sums price quality or billing lanes and unknown is never zero', () => {
  const costs = [{ lane: 'api', costClass: 'calculated', amountMicros: 1_000_000, calls: 1 }, { lane: 'api', costClass: 'fixed', amountMicros: 500_000, calls: 2 }, { lane: 'api', costClass: 'estimated', amountMicros: 9_000_000, calls: 1 }, { lane: 'subscription', costClass: 'calculated', amountMicros: 4_000_000, calls: 1 }, { lane: 'unattributed', costClass: 'unknown', amountMicros: 0, calls: 3 }, { lane: 'api', costClass: 'no_charge', amountMicros: 0, calls: 1 }];
  assert.equal(costCell(costs, 'api', ['calculated', 'fixed']), '$1.50 · 3 calls');
  assert.equal(costCell(costs, 'subscription', ['calculated', 'fixed']), '$4.00 · 1 calls');
  assert.equal(costCell(costs, 'unattributed', ['unknown']), '3 calls · price unknown');
  assert.equal(costCell(costs, 'api', ['no_charge']), '1 calls · no charge');
  assert.equal(costCell(costs, 'subscription', ['estimated']), '—');
});
test('null credential groups identify Dashboard session without inventing a policy or key ID', () => {
  assert.equal(usageGroupLabel('key', null), 'Dashboard session');
  assert.equal(usageGroupLabel('key', 'actual-credential-id'), 'actual-credential-id');
  assert.equal(usageGroupLabel('model', null), 'Unattributed');
});

test('available personal key names include the real ID and missing metadata never becomes a policy label', () => {
  const keys = [{ credentialId: 'key-a', name: 'Studio' }, { credentialId: 'key-b', name: 'Studio' }, { credentialId: 'key-empty', name: '  ' }];
  assert.equal(usageKeyLabel('key-a', keys), 'Studio · key-a');
  assert.equal(usageKeyLabel('key-b', keys), 'Studio · key-b');
  assert.equal(usageKeyLabel('removed-key', keys), 'removed-key');
  assert.equal(usageKeyLabel('key-empty', keys), 'key-empty');
  assert.equal(usageKeyLabel(null, keys), 'Dashboard session');
});
