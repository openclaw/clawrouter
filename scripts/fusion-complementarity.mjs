import assert from 'node:assert/strict';

const strategies = ['strong', 'cascade', 'cheap'];

/** Describe paired saved outcomes; this does not supply a deployable selector. */
export function summarizeFusionComplementarity(records, taskIds, repeats = [1]) {
  assert.ok(Array.isArray(taskIds) && taskIds.length > 0 && taskIds.length <= 1000, 'invalid_task_roster');
  assert.ok(taskIds.every(id => typeof id === 'string' && id.length > 0), 'invalid_task_id');
  assert.equal(new Set(taskIds).size, taskIds.length, 'duplicate_task');
  assert.ok(Array.isArray(repeats) && repeats.length > 0 && repeats.length <= 100, 'invalid_repeats');
  assert.ok(repeats.every(repeat => Number.isSafeInteger(repeat) && repeat > 0), 'invalid_repeat');
  assert.equal(new Set(repeats).size, repeats.length, 'duplicate_repeat');
  assert.ok(Array.isArray(records), 'invalid_records');
  assert.equal(records.length, taskIds.length * repeats.length * strategies.length, 'incomplete_paired_study');
  const indexed = new Map();
  const key = (repeat, caseId, strategy) => JSON.stringify([repeat, caseId, strategy]);
  for (const row of records) {
    assert.ok(row && typeof row === 'object', 'invalid_record');
    assert.ok(taskIds.includes(row.caseId), 'unknown_task');
    assert.ok(repeats.includes(row.repeat), 'unknown_repeat');
    assert.ok(strategies.includes(row.strategy), 'unknown_strategy');
    const identity = key(row.repeat, row.caseId, row.strategy);
    assert.ok(!indexed.has(identity), 'duplicate_outcome');
    for (const field of ['publicPassed', 'fullValid', 'fullPassed']) {
      assert.equal(typeof row[field], 'boolean', 'invalid_verdict');
    }
    // Rejected/missing artifacts already failed workflow acceptance. Accepted
    // artifacts require valid full grading before calling them right or wrong.
    assert.ok(row.fullValid || !row.publicPassed, 'incomplete_full_grading');
    assert.ok(row.fullValid || !row.fullPassed, 'inconsistent_full_grading');
    const passed = row.publicPassed && row.fullValid && row.fullPassed;
    if (row.passed !== undefined) assert.equal(row.passed, passed, 'inconsistent_verdict');
    if (row.strategy === 'cascade') assert.equal(typeof row.escalated, 'boolean', 'unknown_escalation');
    indexed.set(identity, { ...row, passed });
  }
  const matrix = { bothPass: 0, strongOnlyPass: 0, cheapOnlyPass: 0, bothFail: 0 };
  const missedRecoveries = [];
  let cascadePasses = 0, cascadeOnlyPasses = 0, cascadeFalseAccepts = 0;
  for (const repeat of repeats) for (const caseId of taskIds) {
    const [strong, cascade, cheap] = strategies.map(strategy => indexed.get(key(repeat, caseId, strategy)));
    const cell = strong.passed ? cheap.passed ? 'bothPass' : 'strongOnlyPass' : cheap.passed ? 'cheapOnlyPass' : 'bothFail';
    matrix[cell]++;
    if (cascade.passed) cascadePasses++;
    if (cascade.passed && !strong.passed && !cheap.passed) cascadeOnlyPasses++;
    if (cascade.publicPassed && !cascade.fullPassed) cascadeFalseAccepts++;
    if (!cascade.passed && (strong.passed || cheap.passed)) missedRecoveries.push({
      caseId, repeat,
      successfulControls: [strong, cheap].filter(row => row.passed).map(row => row.strategy),
      publicAccepted: cascade.publicPassed,
      escalated: cascade.escalated,
    });
  }
  return {
    uniqueTasks: taskIds.length,
    repeatsPerTask: repeats.length,
    pairedSamples: taskIds.length * repeats.length,
    controlOutcomes: matrix,
    savedControlUnionPasses: matrix.bothPass + matrix.strongOnlyPass + matrix.cheapOnlyPass,
    cascadePasses,
    cascadeOnlyPasses,
    cascadeFalseAccepts,
    rejectedWithoutFullGrading: records.filter(row => !row.publicPassed && !row.fullValid).length,
    missedRecoveries,
    qualifiedProductionGain: false,
  };
}
