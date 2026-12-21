// Apply the caller-side review policy to the already measured fourth step.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runDirectReviewWorkflow} from '../../../../scripts/fusion-verified-workflow.mjs';

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const study = load('results.json');
const scores = load('scores.json');
const out = {};
for (const [task, policies] of Object.entries(study.cases)) {
  out[task] = {};
  for (const [policy, row] of Object.entries(policies)) {
    const score = scores.paths[task][policy];
    // Enough to identify the previously verified artifact and the recorded edit.
    const before = {task, path: policy, step: 3, selected: row.selected};
    const after = row.final === null ? null : {...before, step: 4, edit: row.final};
    const selected = await runDirectReviewWorkflow({
      model: study.usage[row.ids[3]].model, artifact: before, maxRepairAttempts: 0, retainPassingOnRegression: true,
      invoke: () => ({artifact: after, costMicros: 0}),
      verify: ({artifact}) => {
        const checks = (artifact.step === 3 ? score.before_final : score.raw).public;
        return {compilerPassed: checks.executable, runtimePassed: checks.executable && checks.passed === checks.total};
      },
    });
    assert.equal(selected.steps.length, 1);
    assert.ok(Object.hasOwn(selected, 'retainedFrom'));
    const retained = selected.retainedFrom === 'initial';
    assert.deepEqual(selected.artifact, retained ? before : after);
    const metrics = retained ? score.before_final : score.raw;
    out[task][policy] = {
      retained, rawSolved: score.raw_solved,
      selectedSolved: metrics.upstream.complete && Object.values(metrics).every(g => g.passed === g.total),
      upstreamDelta: metrics.upstream.passed - score.raw.upstream.passed,
      transferDelta: metrics.transfer.passed - score.raw.transfer.passed,
    };
  }
}
console.log(JSON.stringify(out, null, 2));
