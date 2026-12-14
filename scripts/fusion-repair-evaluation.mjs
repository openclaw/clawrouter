import assert from 'node:assert/strict';
import { evaluateFusion } from './evaluate-fusion.mjs';
import { comparisonSummary } from './fusion-repair-panel.mjs';

// Assign source identities before running the panel; repetition IDs are not new cases.
export function evaluateRepairPanel(rows, { assignments, configurationIds, evaluationId,
  datasetRevision, graderRevision, split, baseline = 'strong', costMetric = 'costMicros' }) {
  assert.ok(['costMicros', 'normalizedMicros'].includes(costMetric), 'invalid_repair_cost_metric');
  assert.ok(Array.isArray(assignments) && assignments.length > 0, 'missing_repair_assignments');
  assert.deepEqual(Object.keys(configurationIds).sort(), ['cheap', 'fusion', 'strong']);
  const byId = new Map();
  for (const assignment of assignments) {
    assert.deepEqual(Object.keys(assignment).sort(), ['caseId', 'domain', 'id', 'trial']);
    assert.ok(typeof assignment.id === 'string' && assignment.id.length > 0 && !byId.has(assignment.id),
      'duplicate_or_invalid_repair_assignment');
    byId.set(assignment.id, assignment);
  }
  comparisonSummary(rows, [...byId.keys()]);
  const calls = new Set();
  const input = { version: 1, evaluationId, datasetRevision, graderRevision, split,
    records: rows.map(row => {
      const assignment = byId.get(row.id);
      assert.ok(assignment, 'unassigned_repair_row');
      assert.ok(Array.isArray(row.calls), 'missing_repair_calls');
      for (const call of row.calls) {
        assert.ok(typeof call === 'string' && call.length > 0 && !calls.has(call), 'duplicate_or_invalid_repair_call');
        calls.add(call);
      }
      assert.ok(row.files === null || Array.isArray(row.files), 'invalid_repair_files');
      if (row.files === null) {
        assert.equal(row.full, null, 'unexpected_repair_grade');
        assert.equal(row.fullPassed, false, 'invalid_repair_grade');
      } else {
        assert.equal(typeof row.full?.valid, 'boolean', 'missing_repair_grade');
        assert.equal(typeof row.full.passed, 'boolean', 'missing_repair_grade');
        assert.ok(row.full.valid || !row.full.passed, 'invalid_repair_grade');
        assert.equal(row.fullPassed, row.full.valid && row.full.passed, 'invalid_repair_grade');
      }
      return { caseId: assignment.caseId, domain: assignment.domain, trial: assignment.trial,
        strategy: row.mode, configurationId: configurationIds[row.mode], score: Number(row.fullPassed),
        costMicros: row[costMetric], latencyMs: row.workflowMs, callCount: row.calls.length,
        status: row.files !== null && row.full.valid ? 'completed' : 'error' };
    }) };
  return { input, report: evaluateFusion(input, baseline, split) };
}
