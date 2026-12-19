import assert from 'node:assert/strict';
import { runEditUnionWorkflow } from '../../../scripts/fusion-edit-union-workflow.mjs';

// Each task supplies its frozen model responses, public checks and independently graded winning bytes.
export async function compareCandidatePairs({ options, models, verifyChecks, checkSelected }) {
  assert.equal(models.length, 3);
  const budgetMicros = models.reduce((sum, model) => sum + model.maxCostMicros, 0);
  const summary = {};
  for (const maxVerifications of [4, 6]) {
    summary[maxVerifications] = {};
    for (const candidatePairOrder of ['input', 'public-coverage']) {
      let accepted = 0, checks = 0;
      for (const first of models) {
        for (const second of models.filter(model => model !== first)) {
          const third = models.find(model => model !== first && model !== second);
          const result = await runEditUnionWorkflow({
            ...options, models: [first, second, third], budgetMicros,
            tryCandidatePairsWithoutBase: true, candidatePairOrder, maxVerifications,
            verify: async ({ files }) => {
              const outcomes = await verifyChecks(files);
              return candidatePairOrder === 'input' ? Object.values(outcomes).every(Boolean) : outcomes;
            },
          });
          assert.ok(result.verifiedCandidates.length === 3 && result.verifiedCandidates.every(row => !row.passed));
          assert.equal(result.costMicros, budgetMicros);
          if (result.files) {
            checkSelected(result.files);
            accepted++;
          }
          checks += result.checks;
        }
      }
      summary[maxVerifications][candidatePairOrder] = { accepted, checks };
    }
  }
  assert.deepEqual(summary, {
    4: { input: { accepted: 3, checks: 24 }, 'public-coverage': { accepted: 6, checks: 24 } },
    6: { input: { accepted: 6, checks: 27 }, 'public-coverage': { accepted: 6, checks: 24 } },
  });
  return summary;
}
