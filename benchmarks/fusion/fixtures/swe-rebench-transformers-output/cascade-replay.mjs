import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runVerifiedWorkflow} from '../../../../scripts/fusion-verified-workflow.mjs';

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const {calls, supplied_witness: witness, neutral_control: neutral} = load('run.json');
const patches = load('patches.json');
const observations = load('observations.json');

for (const revision of [null, 'neutralrevision', 'namerevision']) {
  const sequence = ['direct', ...(revision ? [revision] : [])];
  const used = [];
  const result = await runVerifiedWorkflow({
    strategy: 'cascade', fallbackMode: 'repair',
    models: {draft: calls[0].model, repair: calls[0].model},
    invoke: ({stage, model, draft, feedback}) => {
      const arm = sequence[used.length];
      const call = calls.find(c => c.arm === arm);
      assert.equal(model, call.model);
      assert.equal(stage, used.length ? 'strong-fallback' : 'draft');
      if (used.length) {
        assert.equal(draft, patches.direct);
        if (revision === 'neutralrevision') {
          assert.deepEqual(feedback.reviewContext, neutral);
          assert.equal(Object.hasOwn(feedback.reviewContext, 'construction'), false);
        } else {
          assert.deepEqual(feedback.reviewContext, witness);
        }
      }
      assert.equal(createHash('sha256').update(patches[arm]).digest('hex'), call.patch_sha256);
      used.push(arm);
      return {artifact: patches[arm], costMicros: call.estimated_micros};
    },
    verify: ({artifact}) => {
      const arm = used.at(-1);
      assert.equal(artifact, patches[arm]);
      const rows = observations[arm];
      const regression = Boolean(revision && rows.names[0] !== 'pass');
      return {compilerPassed: true, runtimePassed: !rows.public.includes('0') && !regression,
        ...(regression ? {reviewContext: revision === 'neutralrevision' ? neutral : witness} : {})};
    },
  });
  assert.deepEqual(used, sequence);
  assert.equal(result.passed, true);
  assert.equal(result.artifact, patches[sequence.at(-1)]);
  console.log(JSON.stringify({used, estimatedMicros: result.costMicros}));
}
