import {runAgreementCascade} from './fusion-agreement-cascade.mjs';
import {snapshotPublicChecks} from './fusion-verified-workflow.mjs';

export async function runCheckedPeer({original, job, verify, probe, generate, signal}) {
  const {peerModel, probeCount} = job.corroboration;
  const candidates = new Map();
  let checkIds;
  const selection = await runAgreementCascade({
    draftModel: 'local/original', peerModel, fallbackModel: job.fallbackModel, selectionPolicy: 'corroborated',
    expectedTests: 1, expectedComparisons: probeCount, deadlineMs: job.deadlineMs, signal,
    async invokeAndVerify({phase, model, signal}) {
      const {artifact, costMicros} = phase === 'draft'
        ? {artifact: original, costMicros: 0} : await generate({phase, model, signal});
      if (artifact === null) return {artifact: null, tests: null, costMicros};
      signal.throwIfAborted();
      const checks = snapshotPublicChecks(await verify(artifact,{signal}), checkIds);
      if (phase === 'draft') {
        if (!checks) throw new Error('original_public_checks_unavailable');
        checkIds = Object.keys(checks);
      }
      let vector = null;
      if (checks && Object.values(checks).every(Boolean)) {
        signal.throwIfAborted();
        const values = await probe(artifact,{signal});
        if (values !== null) {
          if (!Array.isArray(values) || values.length !== probeCount) throw new Error('invalid_checked_text_probe');
          vector = Array.from(values);
          if (vector.some(v => typeof v !== 'string')) throw new Error('invalid_checked_text_probe');
        }
      }
      candidates.set(phase,{text:artifact, checks, vector});
      return {artifact:phase, tests:{valid:true, assertions:1, passed:vector !== null}, costMicros};
    },
    compare({first, second}) {
      const a = candidates.get(first).vector, b = candidates.get(second).vector;
      const mismatches = a.reduce((n,v,i) => n + Number(v !== b[i]),0);
      return {valid:true, compared:probeCount, mismatches, agreed:mismatches === 0};
    },
  });
  const chosen = candidates.get(selection.artifact);
  return {artifact:chosen.text, checks:chosen.checks, passed:selection.passed, probeComplete:chosen.vector !== null,
    selectedAttempt:selection.artifact === 'draft' ? 0 : 2, steps:selection.steps.slice(1),
    agreement:selection.agreement, corroboration:selection.corroboration, costMicros:selection.costMicros};
}
