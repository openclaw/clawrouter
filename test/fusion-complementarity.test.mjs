import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { summarizeFusionComplementarity } from '../scripts/fusion-complementarity.mjs';

function sample(caseId, passes, { repeat = 1, publicAccepted = true, escalated = false } = {}) {
  return ['strong', 'cascade', 'cheap'].map((strategy, index) => ({
    caseId, repeat, strategy, publicPassed: strategy === 'cascade' ? publicAccepted : true,
    fullValid: true, fullPassed: passes[index],
    ...(strategy === 'cascade' ? { escalated } : {}),
  }));
}

test('paired controls separate complementary successes from missed recovery and common failure', () => {
  const ids = ['both', 'strong', 'cheap', 'neither', 'cascade'];
  const rows = [
    ...sample('both', [true, true, true]),
    ...sample('strong', [true, false, false]),
    ...sample('cheap', [false, false, true], { publicAccepted: false, escalated: true }),
    ...sample('neither', [false, false, false]),
    ...sample('cascade', [false, true, false]),
  ];
  assert.deepEqual(summarizeFusionComplementarity(rows, ids), {
    uniqueTasks: 5, repeatsPerTask: 1, pairedSamples: 5,
    controlOutcomes: { bothPass: 1, strongOnlyPass: 1, cheapOnlyPass: 1, bothFail: 2 },
    savedControlUnionPasses: 3, cascadePasses: 2, cascadeOnlyPasses: 1, cascadeFalseAccepts: 2,
    rejectedWithoutFullGrading: 0,
    missedRecoveries: [
      { caseId: 'strong', repeat: 1, successfulControls: ['strong'], publicAccepted: true, escalated: false },
      { caseId: 'cheap', repeat: 1, successfulControls: ['cheap'], publicAccepted: false, escalated: true },
    ],
    qualifiedProductionGain: false,
  });
});

test('repeats remain paired draws of the same tasks, independent of input order', () => {
  const rows = [...sample('task', [true, true, false]), ...sample('task', [false, false, true], { repeat: 2 })];
  const result = summarizeFusionComplementarity(rows.reverse(), ['task'], [1, 2]);
  assert.equal(result.uniqueTasks, 1);
  assert.equal(result.pairedSamples, 2);
  assert.equal(result.missedRecoveries[0].repeat, 2);
});

test('complete distinct outcomes are required for every declared task and repeat', () => {
  const rows = sample('task', [true, false, false]);
  assert.throws(() => summarizeFusionComplementarity(rows.slice(1), ['task']), /incomplete_paired_study/);
  assert.throws(() => summarizeFusionComplementarity([rows[0], rows[0], rows[2]], ['task']), /duplicate_outcome/);
  for (const [field, value, error] of [['caseId', 'other', 'unknown_task'], ['repeat', 2, 'unknown_repeat'], ['strategy', 'other', 'unknown_strategy']]) {
    assert.throws(() => summarizeFusionComplementarity([{ ...rows[0], [field]: value }, ...rows.slice(1)], ['task']), new RegExp(error));
  }
});

test('incomplete or inconsistent grading cannot become evidence of model weakness', () => {
  const rows = sample('task', [true, false, false]);
  for (const [field, value, error] of [['fullValid', false, 'incomplete_full_grading'], ['fullPassed', null, 'invalid_verdict'], ['passed', false, 'inconsistent_verdict']]) {
    assert.throws(() => summarizeFusionComplementarity([{ ...rows[0], [field]: value }, ...rows.slice(1)], ['task']), new RegExp(error));
  }
  assert.throws(() => summarizeFusionComplementarity([rows[0], { ...rows[1], escalated: undefined }, rows[2]], ['task']), /unknown_escalation/);
});

test('passing hidden grading cannot rescue a workflow rejected by its public verifier', () => {
  const rows = sample('task', [true, true, false], { publicAccepted: false });
  const result = summarizeFusionComplementarity(rows, ['task']);
  assert.equal(result.cascadePasses, 0);
  assert.equal(result.cascadeFalseAccepts, 0);
  assert.equal(result.missedRecoveries.length, 1);
});

test('missing full grading is allowed only for a public rejection and remains visible', () => {
  const rows = sample('task', [true, false, false], { publicAccepted: false });
  rows[1].fullValid = false;
  const result = summarizeFusionComplementarity(rows, ['task']);
  assert.equal(result.rejectedWithoutFullGrading, 1);
  assert.equal(result.cascadePasses, 0);
  assert.equal(result.cascadeFalseAccepts, 0);
  rows[1].fullPassed = true;
  assert.throws(() => summarizeFusionComplementarity(rows, ['task']), /inconsistent_full_grading/);
});

test('invalid rosters and repeats fail before inspecting outcomes', () => {
  for (const ids of [[], null, ['task', 'task'], ['']]) assert.throws(() => summarizeFusionComplementarity([], ids));
  for (const repeats of [[], null, [1, 1], [0], [1.5], [NaN]]) assert.throws(() => summarizeFusionComplementarity([], ['task'], repeats));
  assert.throws(() => summarizeFusionComplementarity(null, ['task']), /invalid_records/);
  assert.throws(() => summarizeFusionComplementarity([null, null, null], ['task']), /invalid_record/);
});

test('published three-repeat confirmation retains every trial and its unrecovered controls', () => {
  const report = JSON.parse(readFileSync(new URL('../docs/fusion-final-confirmation-study.json', import.meta.url), 'utf8'));
  const taskIds = report.workflowOutcomes.filter(row => row.trial === 1 && row.strategy === 'strong').map(row => row.caseId);
  assert.equal(taskIds.length, report.cohort.qualified);
  const rows = report.workflowOutcomes.map(row => ({ ...row, repeat: row.trial }));
  const result = summarizeFusionComplementarity(rows, taskIds, [1, 2, 3]);
  assert.equal(result.uniqueTasks, 30);
  assert.equal(result.pairedSamples, 90);
  assert.deepEqual(result.controlOutcomes, { bothPass: 70, strongOnlyPass: 15, cheapOnlyPass: 0, bothFail: 5 });
  assert.equal(result.savedControlUnionPasses, 85);
  assert.equal(result.cascadePasses, 81);
  assert.equal(result.cascadeOnlyPasses, 0);
  assert.equal(result.cascadeFalseAccepts, 0);
  assert.equal(result.rejectedWithoutFullGrading, 14);
  assert.equal(result.missedRecoveries.length, 4);
  assert.equal(result.missedRecoveries.filter(row => row.escalated).length, 3);
  assert.ok(result.missedRecoveries.every(row => !row.publicAccepted));
});
