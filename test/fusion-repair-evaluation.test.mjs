import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateRepairPanel } from '../scripts/fusion-repair-evaluation.mjs';

function fixture() {
  const assignments = [
    { id: 'a/1', caseId: 'a', domain: 'library-a', trial: 1 },
    { id: 'a/2', caseId: 'a', domain: 'library-a', trial: 2 },
    { id: 'b/1', caseId: 'b', domain: 'library-b', trial: 1 },
  ];
  const rows = assignments.flatMap(({ id, caseId }) => ['cheap', 'strong', 'fusion'].map(mode => {
    const fullPassed = mode === 'strong' || caseId === 'a';
    return { id, mode, fullPassed, files: [{ path: 'source', content: 'PRIVATE_SOURCE' }],
      full: { valid: true, passed: fullPassed, output: 'PRIVATE_DIAGNOSTIC' },
      public: { output: 'PRIVATE_PUBLIC_DIAGNOSTIC' }, calls: [id + '/' + mode],
      costMicros: mode === 'strong' ? 10 : 1, normalizedMicros: mode === 'strong' ? 20 : 2,
      workflowMs: 3 };
  }));
  const options = { assignments, configurationIds: { cheap: 'cheap-v1', strong: 'strong-v1', fusion: 'fusion-v1' },
    evaluationId: 'development-panel', datasetRevision: 'dataset-v1', graderRevision: 'native-v1', split: 'development' };
  return { rows, options };
}

test('repeated draws retain source identity and equal-case weighting in the existing evaluator', () => {
  const { rows, options } = fixture(), before = structuredClone({ rows, options });
  const { input, report } = evaluateRepairPanel(rows, options);
  const cheap = report.strategies.find(row => row.strategy === 'cheap');
  assert.equal(cheap.cases, 2); assert.equal(cheap.runs, 3);
  assert.equal(cheap.meanScore, .5, 'two repeats of the easy case cannot inflate accuracy to 2/3');
  assert.equal(cheap.totalCostMicros, 3, 'every repeated draw remains charged');
  assert.equal(report.split, 'development');
  assert.equal(report.comparisons.find(row => row.strategy === 'fusion').binaryTaskLoss.casesWithLostBaselineSuccess, 1);
  assert.ok(!JSON.stringify(input).includes('PRIVATE_'), 'export only metrics and declared identities');
  assert.deepEqual({ rows, options }, before);
});

test('failed artifacts keep all attempted calls, cost, latency and an error score', () => {
  const { rows, options } = fixture(), row = rows[0];
  Object.assign(row, { files: null, full: null, fullPassed: false, calls: ['first', 'fallback'], costMicros: 7, workflowMs: 19 });
  const { input } = evaluateRepairPanel(rows, options);
  assert.deepEqual(input.records[0], { caseId: 'a', domain: 'library-a', trial: 1,
    strategy: 'cheap', configurationId: 'cheap-v1', score: 0, costMicros: 7, latencyMs: 19, callCount: 2, status: 'error' });
  Object.assign(row, { files: [], full: { valid: false, passed: false } });
  assert.equal(evaluateRepairPanel(rows, options).input.records[0].status, 'error');
});

test('normalized cost requires explicit selection and keeps actual costs intact', () => {
  const { rows, options } = fixture();
  assert.equal(evaluateRepairPanel(rows, options).input.records[0].costMicros, 1);
  assert.equal(evaluateRepairPanel(rows, { ...options, costMetric: 'normalizedMicros' }).input.records[0].costMicros, 2);
  assert.throws(() => evaluateRepairPanel(rows, { ...options, costMetric: 'unknown' }), /cost_metric/);
});

test('missing, duplicate, unknown or conflicting assignments fail rather than dropping rows', () => {
  for (const mutate of [
    x => x.options.assignments.pop(),
    x => x.options.assignments.push(x.options.assignments[0]),
    x => { x.options.assignments[0].id = 'unknown'; },
    x => { x.options.assignments[1].trial = 1; },
    x => { x.options.assignments[1].domain = 'different'; },
    x => x.rows.pop(),
  ]) {
    const { rows, options } = fixture(), state = { rows, options }; mutate(state);
    assert.throws(() => evaluateRepairPanel(state.rows, state.options));
  }
});

test('invalid outcomes, duplicate calls and absent split cannot become valid comparisons', () => {
  for (const mutate of [
    x => { x.rows[0].full.passed = false; },
    x => { x.rows[0].full.valid = false; },
    x => { x.rows[0].calls = ['same', 'same']; },
    x => { x.rows[1].calls = x.rows[0].calls; },
    x => { x.rows[0].calls = [null]; },
    x => { delete x.options.split; },
    x => { x.rows[0].normalizedMicros = -1; },
  ]) {
    const state = fixture(); mutate(state);
    assert.throws(() => evaluateRepairPanel(state.rows, state.options));
  }
});
