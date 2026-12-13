import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreFallbackDecisions } from '../scripts/fusion-fallback-evaluation.mjs';

const row = (id, extra = {}) => ({ id, publicPassed: true, draftPassed: true,
  strongPassed: true, draftNormalizedMicros: 3, strongNormalizedMicros: 10, ...extra });
const decision = (id, action = 'stop', extra = {}) => ({ id, decision: action,
  valid: true, routerNormalizedMicros: 0, ...extra });

test('fallback charges both model attempts and every router cost', () => {
  const result = scoreFallbackDecisions([row('a'), row('b')],
    [decision('b', 'fallback', { routerNormalizedMicros: 5 }), decision('a')]);
  assert.equal(result.total.normalizedMicros, 21);
  assert.equal(result.total.strongNormalizedMicros, 20);
  assert.equal(result.total.tinyNormalizedMicros, 6);
  assert.equal(result.total.routerNormalizedMicros, 5);
  assert.equal(result.developmentLead, false);
});

test('invalid decisions and failed public checks always fall back', () => {
  const result = scoreFallbackDecisions([row('a'), row('b', { publicPassed: false })],
    [decision('a', 'stop', { valid: false }), decision('b')]);
  assert.equal(result.total.stopped, 0);
  assert.equal(result.total.fallback, 2);
  assert.equal(result.total.invalid, 1);
  assert.equal(result.total.normalizedMicros, 26);
});

test('saving cost without improving tiny-only is not a fusion gain', () => {
  const result = scoreFallbackDecisions([row('a')], [decision('a')]);
  assert.equal(result.total.normalizedMicros, 3);
  assert.equal(result.developmentLead, false);
  assert.equal(result.productionQualified, false);
});

test('a hidden regression disqualifies an otherwise cheaper policy', () => {
  const result = scoreFallbackDecisions([row('a', { draftPassed: false })], [decision('a')]);
  assert.equal(result.total.lostStrongSuccesses, 1);
  assert.equal(result.developmentLead, false);
});

test('a gain requires quality above tiny-only and savings against strong-only', () => {
  const rows = [row('a'), row('b'), row('c'), row('d', { publicPassed: false, draftPassed: false })];
  const result = scoreFallbackDecisions(rows, rows.map(r => decision(r.id)));
  assert.equal(result.total.successes, 4);
  assert.equal(result.total.tinySuccesses, 3);
  assert.equal(result.total.normalizedMicros, 22);
  assert.equal(result.total.strongNormalizedMicros, 40);
  assert.equal(result.developmentLead, true);
});

test('panels, booleans and costs are validated before scoring', () => {
  for (const [rows, decisions] of [
    [[], []], [[row('a')], []], [[row('a')], [decision('b')]],
    [[row('a'), row('a')], [decision('a'), decision('b')]],
    [[row('a'), row('b')], [decision('a'), decision('a')]],
    [[row('a', { strongPassed: 1 })], [decision('a')]],
    [[row('a', { strongNormalizedMicros: -1 })], [decision('a')]],
    [[row('a')], [decision('a', 'review')]],
    [[row('a')], [decision('a', 'stop', { valid: 1 })]],
    [[row('a')], [decision('a', 'stop', { routerNormalizedMicros: 0.5 })]],
    [[row('a', { draftNormalizedMicros: Number.MAX_SAFE_INTEGER })], [decision('a', 'fallback')]],
  ]) assert.throws(() => scoreFallbackDecisions(rows, decisions));
});
