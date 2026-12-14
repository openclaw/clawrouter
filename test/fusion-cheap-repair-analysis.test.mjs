import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCheapRepair } from '../scripts/fusion-cheap-repair-analysis.mjs';

const study = {
  cases: [{ id: 'one', repository: 'example/repo' }],
  workflows: ['cascade', 'baseline', 'strong'].map(strategy => ({
    caseId: 'one', strategy, fullPassed: true, publicPassed: true,
    costMicros: strategy === 'cascade' ? 1 : 100, workflowMs: 1,
  })),
};

test('paired analysis compares costs without implying production qualification', () => {
  const result = analyzeCheapRepair(study);
  assert.equal(result.comparisonToBaseline.costSavingsPercent, 99);
  assert.equal(result.passesDevelopmentGate, true);
  assert.equal(result.productionQualified, false);
});

test('paired analysis refuses duplicate or absent controls', () => {
  for (const workflows of [study.workflows.slice(1), [...study.workflows, study.workflows[0]]]) {
    assert.throws(() => analyzeCheapRepair({ ...study, workflows }));
  }
});

test('quality regression against strong alone still rejects a cheap candidate', () => {
  const workflows = study.workflows.map(row => ({ ...row, fullPassed: row.strategy === 'strong', publicPassed: row.strategy === 'strong' }));
  const result = analyzeCheapRepair({ ...study, workflows });
  assert.deepEqual(result.regressionCaseIds, ['one']);
  assert.equal(result.passesDevelopmentGate, false);
});

test('a false acceptance rejects an otherwise cheap and fast candidate', () => {
  const workflows = study.workflows.map(row => ({ ...row, fullPassed: false, publicPassed: row.strategy === 'cascade' }));
  assert.equal(analyzeCheapRepair({ ...study, workflows }).passesDevelopmentGate, false);
});
