import assert from 'node:assert/strict';
import test from 'node:test';
import { fitDomainPolicy, modelForDomain } from '../scripts/fusion-domain-router.mjs';

test('domains get a calibrated choice, unseen domains inherit the global winner', () => {
  const policy = fitDomainPolicy({models: ['a', 'b'], cases: [
    {id: 'a1', domain: '__proto__', attempts: 8, successes: [8, 0]},
    {id: 'b1', domain: 'retail', attempts: 1, successes: [0, 1]},
    {id: 'b2', domain: 'retail', attempts: 1, successes: [0, 1]},
  ]});
  assert.equal(modelForDomain(policy, 'retail'), 'b');
  assert.equal(modelForDomain(policy, '__proto__'), 'a');
  assert.equal(modelForDomain(policy, 'constructor'), 'b');
  assert.equal(modelForDomain(JSON.parse(JSON.stringify(policy)), 'new-domain'), 'b');
});

test('ties prefer the first declared model', () => {
  const policy = fitDomainPolicy({models: ['first', 'second'], cases: [
    {id: 'a', domain: 'sales', attempts: 2, successes: [1, 1]},
  ]});
  assert.equal(policy.defaultModel, 'first');
  assert.equal(modelForDomain(policy, 'sales'), 'first');
});

test('fails on duplicate cases and impossible scores', () => {
  const row = {id: '1', domain: 'sales', attempts: 1, successes: [1, 0]};
  for (const cases of [[row, row], [{...row, successes: [2, 0]}], [{...row, attempts: 0}]]) {
    assert.throws(() => fitDomainPolicy({models: ['a', 'b'], cases}), /invalid_domain_case/);
  }
});

test('equivalent fractional success rates preserve model priority', () => {
  const policy = fitDomainPolicy({models: ['first', 'second'], cases: [
    {id: 'a', domain: 'retail', attempts: 10, successes: [3, 1]},
    {id: 'b', domain: 'retail', attempts: 5, successes: [0, 1]},
  ]});
  assert.equal(policy.defaultModel, 'first');
});

test('priority is measured against the maximum score for three-way near ties', () => {
  const policy = fitDomainPolicy({models: ['a', 'b', 'c'], cases: [
    {id: '1', domain: 'retail', attempts: 10 ** 13, successes: [0, 9, 18]},
  ]});
  assert.equal(policy.defaultModel, 'b');
  assert.equal(modelForDomain(policy, 'retail'), 'b');
});

test('sparse model or result vectors cannot enter the calibration table', () => {
  const row = {id: '1', domain: 'sales', attempts: 1, successes: [1, 0]};
  assert.throws(() => fitDomainPolicy({models: ['a', ,], cases: [row]}), /invalid_domain_calibration/);
  assert.throws(() => fitDomainPolicy({models: ['a', 'b'], cases: [{...row, successes: [1, ,]}]}), /invalid_domain_case/);
});
