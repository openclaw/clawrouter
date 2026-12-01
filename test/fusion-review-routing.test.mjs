import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { reviewRouteFeatures, fitReviewRoute, stopReview, groupedReviewValidation, scoreReviewDecisions } from '../scripts/fusion-review-routing.mjs';

const row = (id, group, size, draftPassed = true) => ({ id, group, publicPassed: true, draftPassed, reviewPassed: true,
  draftNormalizedMicros: 10, reviewNormalizedMicros: 100,
  features: { sourceBytes: size, changedBytes: 5, changedPermille: 10, editPaths: 1, attempts: 1 } });

test('features use exact candidate paths and bounded byte changes, without outcomes', () => {
  const files = [{ path: 'a.go', content: 'abcd' }];
  assert.deepEqual(reviewRouteFeatures(files, files, 1),
    { sourceBytes: 4, changedBytes: 0, changedPermille: 0, editPaths: 1, attempts: 1 });
  assert.equal(reviewRouteFeatures(files, [{ path: 'a.go', content: 'abXYd' }], 2).changedBytes, 3);
  assert.throws(() => reviewRouteFeatures(files, [{ path: 'b.go', content: '' }], 1));
});

test('training preserves successful reviews and never stops failed public checks', () => {
  const rows = [row('a', 'a', 1), row('b', 'b', 10, false)];
  const trained = fitReviewRoute(rows);
  assert.equal(trained.score.lostSuccesses, 0);
  assert.equal(trained.score.stopped, 1);
  assert.equal(stopReview({ ...rows[0], publicPassed: false }, { kind: 'stop' }), false);
  assert.equal(stopReview({ ...rows[1], draftPassed: true }, trained.policy), false);
});

test('every repetition of a task is excluded from its training fold', () => {
  const rows = [row('a1', 'a', 1), row('a2', 'a', 2), row('b1', 'b', 10, false), row('c1', 'c', 3)];
  const result = groupedReviewValidation(rows);
  for (const fold of result.folds) {
    assert.ok(fold.trainingIds.every(id => rows.find(row => row.id === id).group !== fold.group));
    assert.deepEqual(fold.testingIds, rows.filter(row => row.group === fold.group).map(row => row.id));
  }
  const changedLabels = rows.map(item => item.group === 'a' ? { ...item, draftPassed: false } : item);
  assert.deepEqual(groupedReviewValidation(changedLabels).folds.find(fold => fold.group === 'a').policy,
    result.folds.find(fold => fold.group === 'a').policy);
});

test('task transfer failure rejects a seemingly perfect fitted policy', () => {
  const rows = [row('a', 'a', 1), row('b', 'b', 1, false)];
  assert.equal(fitReviewRoute([rows[0]]).score.lostSuccesses, 0);
  const result = groupedReviewValidation(rows);
  assert.equal(result.total.lostSuccesses, 1);
  assert.equal(result.developmentLead, false);
  assert.equal(result.productionQualified, false);
});

test('saved development pairs expose training-only savings that do not transfer', async () => {
  const { rows } = JSON.parse(await readFile(new URL('../docs/fusion-review-routing-study.json', import.meta.url)));
  assert.equal(rows.length, 32);
  assert.equal(new Set(rows.map(row => row.group)).size, 12);
  const fitted = fitReviewRoute(rows);
  assert.deepEqual(fitted.policy, { kind: 'stump', feature: 'sourceBytes', threshold: 1840, direction: 'le' });
  assert.equal(fitted.score.lostSuccesses, 0);
  assert.equal(fitted.score.normalizedMicros, 520063);
  const tasks = groupedReviewValidation(rows);
  const repositories = groupedReviewValidation(rows.map(row => ({ ...row, group: row.repository })));
  for (const result of [tasks, repositories]) {
    assert.equal(result.total.lostSuccesses, 5);
    assert.equal(result.total.reviewSuccesses, 32);
    assert.equal(result.developmentLead, false);
    assert.equal(result.productionQualified, false);
  }
});

const decision = (id, choice = 'stop', cost = 0, valid = true) =>
  ({ id, decision: choice, valid, judgeNormalizedMicros: cost });

test('measured decisions retain every judge cost and fail closed on invalid or public rejection', () => {
  const rows = [row('a', 'a', 1), row('b', 'b', 1), { ...row('c', 'c', 1), publicPassed: false }];
  const result = scoreReviewDecisions(rows, [decision('a', 'stop', 15),
    decision('b', 'stop', 25, false), decision('c', 'stop', 35)]);
  assert.equal(result.total.stopped, 1);
  assert.equal(result.total.invalid, 1);
  assert.equal(result.total.judgeNormalizedMicros, 75);
  assert.equal(result.total.normalizedMicros, 285);
  assert.equal(result.total.reviewNormalizedMicros, 300);
  assert.equal(result.developmentLead, false);
  assert.equal(result.productionQualified, false);
});

test('cost savings never override lost successful reviews', () => {
  const result = scoreReviewDecisions([row('a', 'a', 1, false)], [decision('a', 'stop', 5)]);
  assert.equal(result.total.normalizedMicros, 15);
  assert.equal(result.total.lostSuccesses, 1);
  assert.equal(result.developmentLead, false);
});

test('measured decisions require an exact panel and nonnegative integer costs', () => {
  const rows = [row('a', 'a', 1), row('b', 'b', 1)];
  for (const decisions of [[decision('a')], [decision('a'), decision('a')],
    [decision('a'), decision('c')], [decision('a'), decision('b', 'stop', -1)],
    [decision('a'), decision('b', 'stop', NaN)], [decision('a'), decision('b', 'stop', 0.5)],
    [decision('a'), { ...decision('b'), valid: 'true' }],
    [decision('a'), decision('b', 'unknown')]]) {
    assert.throws(() => scoreReviewDecisions(rows, decisions));
  }
});

test('measured development replay rejects overhead-only and lossy savings', async () => {
  const { rows } = JSON.parse(await readFile(new URL('../docs/fusion-review-routing-study.json', import.meta.url)));
  const { policies } = JSON.parse(await readFile(new URL('../docs/fusion-review-decisions-study.json', import.meta.url)));
  const expected = [
    { stopped: 9, successes: 32, lostSuccesses: 0, normalizedMicros: 515609, invalid: 7, judgeNormalizedMicros: 31535 },
    { stopped: 15, successes: 29, lostSuccesses: 3, normalizedMicros: 357860, invalid: 0, judgeNormalizedMicros: 42850 },
  ];
  assert.equal(policies.length, expected.length);
  for (const [index, policy] of policies.entries()) {
    const result = scoreReviewDecisions(rows, policy.decisions);
    for (const [key, value] of Object.entries(expected[index])) assert.equal(result.total[key], value);
    assert.equal(result.total.reviewNormalizedMicros, 558071);
    assert.equal(result.developmentLead, false);
    assert.equal(result.productionQualified, false);
  }
});
