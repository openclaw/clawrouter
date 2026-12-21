import assert from 'node:assert/strict';
import { reviewPendingChoicesByStrength } from '../../../../scripts/fusion-action-review.mjs';
import { choice, cohort, hash, publishedRows } from './cases.mjs';
import { requirementResultsFor } from './constraint.mjs';

const root = process.argv[2];
if (!root) throw new Error('Usage: node check-transfer.mjs /path/to/LLMBar');
const live = await cohort(root);
const liveIds = new Set(live.map(r => r.subset + '/' + r.id));
const pair = item => hash([item.conversation, item.candidates.map(c => c.message.content).sort()]);
const earlier = new Set(live.map(pair)), seen = new Set(), bySubset = {};
const needsModel = new Error('Judgment needed');
for (const subset of ['Normal', 'Constraint']) {
  const counts = bySubset[subset] = { total: 0, covered: 0, correct: 0, wrong: 0, unresolved: 0, repeatedPair: 0 };
  const rows = await publishedRows(root, subset);
  for (const [id, row] of rows.entries()) {
    if (liveIds.has(subset + '/' + id)) continue;
    const item = { conversation: row.input, candidates: [row.output_1, row.output_2].map(choice) };
    const key = pair(item);
    assert.ok(!earlier.has(key), 'overlaps initial native cohort');
    counts.repeatedPair += Number(seen.has(key));
    seen.add(key);
    counts.total++;
    try {
      const result = await reviewPendingChoicesByStrength({ ...item, reviewers: ['primary', 'peer'],
        requirementResults: requirementResultsFor(item), complete() { throw needsModel; } });
      assert.equal(result.basis, 'requirement');
      assert.equal(result.calls, 0);
      counts.covered++;
      assert.ok([1, 2].includes(row.label));
      if (result.index === row.label - 1) counts.correct++;
      else counts.wrong++;
    } catch (e) {
      if (e !== needsModel) throw e;
      counts.unresolved++;
    }
  }
}
console.log(JSON.stringify(bySubset, null, 2));
