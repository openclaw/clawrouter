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

test('chooses the cheapest eligible model separately for known domains and the global fallback', () => {
  const models = ['premium', 'balanced', 'budget'];
  const cases = [
    { id: 'a', domain: 'a', attempts: 100, successes: [91, 89, 88], meanCosts: [9, 3, 1] },
    { id: 'b', domain: 'b', attempts: 10, successes: [10, 9, 9], meanCosts: [8, 2, 0] },
  ];
  const policy = fitDomainPolicy({ models, cases, maxSuccessRateDrop: 0.02 });
  assert.equal(modelForDomain(policy, 'a'), 'balanced');
  assert.equal(modelForDomain(policy, 'b'), 'premium');
  assert.equal(modelForDomain(policy, 'unknown'), 'premium');
  assert.equal(fitDomainPolicy({ models, cases }).domains.a, 'premium');
});

test('at zero drop uses measured costs to break success ties, then declaration order', () => {
  const cases = [{ id: 'a', domain: 'a', attempts: 5, successes: [5, 5, 5, 4], meanCosts: [7, 0, 0, 0] }];
  const models = ['a', 'b', 'c', 'd'];
  assert.equal(fitDomainPolicy({ models, cases, maxSuccessRateDrop: 0 }).domains.a, 'b');
  assert.equal(fitDomainPolicy({ models, cases, maxSuccessRateDrop: 1 }).domains.a, 'b');
});

test('cost-aware fitting refuses unknown prices or invalid margins', () => {
  const models = ['a', 'b'], row = { id: 'a', domain: 'a', attempts: 2, successes: [1, 2] };
  for (const meanCosts of [undefined, [1], [0, null], [-1, 0], [NaN, 0], [0, Infinity], [1, ,]]) {
    assert.throws(() => fitDomainPolicy({ models, cases: [{ ...row, meanCosts }], maxSuccessRateDrop: 0.02 }), /invalid_domain_case/);
  }
  for (const maxSuccessRateDrop of [-0.01, 1.01, null, NaN, '0.02']) {
    assert.throws(() => fitDomainPolicy({ models, cases: [row], maxSuccessRateDrop }), /invalid_domain_calibration/);
  }
});

test('mean costs stay finite for large finite prices and unequal case trial counts', () => {
  const models = ['costly', 'cheaper'], cases = [1, 3, 8].map(attempts => ({
    id: String(attempts), domain: 'test', attempts, successes: [0, 0],
    meanCosts: [Number.MAX_VALUE, Number.MAX_VALUE * 0.9],
  }));
  assert.equal(fitDomainPolicy({ models, cases, maxSuccessRateDrop: 0 }).defaultModel, 'cheaper');
});

test('equal means preserve success priority in either calibration order', () => {
  const cases = [[1, 0], [0, 0], [0, 1]].map((meanCosts, i) => ({
    id: String(i), domain: 'test', attempts: 100, successes: [100, 99], meanCosts,
  }));
  for (const rows of [cases, cases.toReversed()]) {
    const p = fitDomainPolicy({ models: ['better', 'other'], cases: rows, maxSuccessRateDrop: 0.02 });
    assert.equal(p.defaultModel, 'better');
    assert.equal(modelForDomain(p, 'test'), 'better');
  }
});
