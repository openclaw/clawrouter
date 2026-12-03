import assert from 'node:assert/strict';

export const reviewFeatures = ['sourceBytes', 'changedBytes', 'changedPermille', 'editPaths', 'attempts'];

// All inputs exist when the draft is selected, before a reviewer or hidden test.
export function reviewRouteFeatures(originals, candidate, attempts) {
  assert.ok(Number.isSafeInteger(attempts) && attempts > 0);
  assert.equal(new Set(originals.map(file => file.path)).size, originals.length);
  assert.deepEqual(candidate.map(file => file.path).sort(), originals.map(file => file.path).sort());
  let sourceBytes = 0, changedBytes = 0;
  for (const original of originals) {
    const current = candidate.find(file => file.path === original.path);
    const before = Buffer.from(original.content), after = Buffer.from(current.content);
    sourceBytes += before.length;
    let start = 0, end = 0;
    while (start < before.length && start < after.length && before[start] === after[start]) start++;
    while (end < before.length - start && end < after.length - start
      && before[before.length - end - 1] === after[after.length - end - 1]) end++;
    changedBytes += before.length + after.length - 2 * (start + end);
  }
  return { sourceBytes, changedBytes, changedPermille: Math.floor(1000 * changedBytes / Math.max(1, sourceBytes)),
    editPaths: originals.length, attempts };
}

export function stopReview(row, policy) {
  if (!row.publicPassed || policy.kind === 'review') return false;
  if (policy.kind === 'stop') return true;
  assert.equal(policy.kind, 'stump');
  assert.ok(reviewFeatures.includes(policy.feature));
  assert.ok(['le', 'gt'].includes(policy.direction));
  assert.ok(Number.isSafeInteger(policy.threshold) && policy.threshold >= 0);
  return policy.direction === 'le' ? row.features[policy.feature] <= policy.threshold
    : row.features[policy.feature] > policy.threshold;
}

export function scoreReviewRoute(rows, policy) {
  const out = { trials: rows.length, stopped: 0, successes: 0, reviewSuccesses: 0, lostSuccesses: 0,
    normalizedMicros: 0, reviewNormalizedMicros: 0 };
  for (const row of rows) {
    const stop = stopReview(row, policy), passed = stop ? row.draftPassed : row.reviewPassed;
    out.stopped += Number(stop);
    out.successes += Number(passed);
    out.reviewSuccesses += Number(row.reviewPassed);
    out.lostSuccesses += Number(row.reviewPassed && !passed);
    out.normalizedMicros += stop ? row.draftNormalizedMicros : row.reviewNormalizedMicros;
    out.reviewNormalizedMicros += row.reviewNormalizedMicros;
  }
  return out;
}

function validateRows(rows) {
  assert.ok(Array.isArray(rows) && rows.length > 0);
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  for (const row of rows) {
    assert.equal(typeof row.group, 'string'); assert.ok(row.group.length);
    for (const key of ['publicPassed', 'draftPassed', 'reviewPassed']) assert.equal(typeof row[key], 'boolean');
    for (const key of ['draftNormalizedMicros', 'reviewNormalizedMicros'])
      assert.ok(Number.isSafeInteger(row[key]) && row[key] >= 0);
    assert.ok(row.reviewNormalizedMicros >= row.draftNormalizedMicros);
    for (const key of reviewFeatures) assert.ok(Number.isSafeInteger(row.features[key]) && row.features[key] >= 0);
  }
}

export function fitReviewRoute(rows) {
  validateRows(rows);
  let policy = { kind: 'review' }, score = scoreReviewRoute(rows, policy);
  const candidates = [{ kind: 'stop' }];
  for (const feature of reviewFeatures) {
    for (const threshold of [...new Set(rows.map(row => row.features[feature]))].sort((a, b) => a - b))
      for (const direction of ['le', 'gt']) candidates.push({ kind: 'stump', feature, threshold, direction });
  }
  for (const candidate of candidates) {
    const next = scoreReviewRoute(rows, candidate);
    if (next.lostSuccesses === 0 && next.normalizedMicros < score.normalizedMicros) {
      policy = candidate; score = next;
    }
  }
  return { policy, score };
}

export function groupedReviewValidation(rows) {
  validateRows(rows);
  const groups = [...new Set(rows.map(row => row.group))].sort();
  assert.ok(groups.length > 1, 'review_validation_requires_multiple_tasks');
  const folds = groups.map(group => {
    const training = rows.filter(row => row.group !== group), testing = rows.filter(row => row.group === group);
    const { policy } = fitReviewRoute(training);
    return { group, trainingIds: training.map(row => row.id), testingIds: testing.map(row => row.id),
      policy, score: scoreReviewRoute(testing, policy) };
  });
  const total = Object.fromEntries(Object.keys(folds[0].score).map(key => [key, folds.reduce((sum, fold) => sum + fold.score[key], 0)]));
  return { folds, total, developmentLead: total.lostSuccesses === 0 && total.stopped > 0
    && total.normalizedMicros <= .8 * total.reviewNormalizedMicros, productionQualified: false };
}

export function scoreReviewDecisions(rows, decisions) {
  validateRows(rows);
  assert.ok(Array.isArray(decisions));
  assert.equal(decisions.length, rows.length, 'review_decisions_require_exact_panel');
  const indexed = new Map(decisions.map(decision => [decision.id, decision]));
  assert.equal(indexed.size, decisions.length, 'duplicate_review_decision');
  const total = { ...scoreReviewRoute([], { kind: 'review' }), invalid: 0, judgeNormalizedMicros: 0 };
  for (const row of rows) {
    const decision = indexed.get(row.id);
    assert.ok(decision, 'missing_review_decision');
    assert.ok(['review', 'stop'].includes(decision.decision));
    assert.equal(typeof decision.valid, 'boolean');
    assert.ok(Number.isSafeInteger(decision.judgeNormalizedMicros) && decision.judgeNormalizedMicros >= 0);
    const policy = { kind: decision.valid ? decision.decision : 'review' };
    const score = scoreReviewRoute([row], policy);
    for (const key of Object.keys(score)) total[key] += score[key];
    total.invalid += Number(!decision.valid);
    total.judgeNormalizedMicros += decision.judgeNormalizedMicros;
    total.normalizedMicros += decision.judgeNormalizedMicros;
  }
  return { total, developmentLead: total.lostSuccesses === 0 && total.stopped > 0
    && total.normalizedMicros <= .8 * total.reviewNormalizedMicros, productionQualified: false };
}
