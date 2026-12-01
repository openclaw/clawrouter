import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { reviewRouteFeatures, fitReviewRoute, stopReview, groupedReviewValidation } from '../scripts/fusion-review-routing.mjs';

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
