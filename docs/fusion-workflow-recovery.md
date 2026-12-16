# Recover a failed artifact before another model call

`runVerifiedWorkflow` accepts an optional `recoverArtifact` callback. It runs once per failed, non-null model artifact, before the workflow chooses its next model call. A caller can use bounded edit-subset search to remove a damaging edit without paying for another generation. This is caller-side and opt-in; Worker routing and deployed state contracts are unchanged.

```js
import {runVerifiedWorkflow} from '../scripts/fusion-verified-workflow.mjs';
import {selectVerifiedEditSubset} from '../scripts/fusion-verified-edit-subset.mjs';

const result = await runVerifiedWorkflow({
  models,
  strategy: 'cascade',
  invoke,
  verify,
  recoverArtifact: async ({artifact, verification, stage, model, signal}) => {
    const selected = await selectVerifiedEditSubset({
      task,
      originals,
      expectedDigests,
      edits: artifact.edits,
      maxRemovedEdits: 1,
      maxVerifications: 8,
      verify: async files => {
        signal.throwIfAborted();
        return verifyPublicFiles(files, {signal});
      },
    });
    return selected.files
      ? {artifact: {...artifact, files: selected.files, retainedIndices: selected.retainedIndices}}
      : null;
  },
});
```

The example assumes model artifacts contain `files` and `edits`, and the normal `verify` callback checks `artifact.files`. Source digests and originals must be retained independently before generation. Store `retainedIndices` as the authoritative applied-edit provenance; the original `edits` remain the model's complete proposal.

Recovery runs when compiler or runtime verification fails, under any of the three strategies. Passing, null and advisory-only failures skip it. The callback receives copies of the artifact and verification, plus the original stage, model and shared abort signal. Return `null` to decline, or an object with exactly one enumerable key, `artifact`, holding a non-null, structured-cloneable candidate. Extra receipt fields and undefined returns are rejected.

The normal verifier always checks a returned candidate again. Recovery is accepted only if compiler and runtime pass and `advisoryPassed` is not false. A declined or rejected recovery preserves the original artifact and feedback for the existing repair/fallback policy. Exceptions, malformed receipts, cancellation and deadline expiry stop the workflow; they never authorize an extra model call.

Recovery adds no model step and preserves the original generation charge and model attribution. Its step gains `recovery: {status, originalRuntimePassed, originalCompilerPassed}`, where status is `accepted`, `rejected` or `declined`. Omit the callback to retain the existing step shape and behavior. Callback work and the second verification are included in step elapsed time.

The workflow supplies its existing deadline and cancellation signal. Callbacks must propagate that signal to their own operations: stopping the workflow cannot forcibly stop callback work that ignores cancellation. Callers own verifier limits and resource accounting. Keep this hook local; any provider use inside it would require separate admission and accounting and is not represented by the workflow's model-call limit or generation cost.

## Cached integration check

Four saved Sol drafts from the [subset study](fusion-verified-edit-subset.md) were replayed through the old workflow, the new workflow with recovery omitted, and the new workflow with recovery enabled. Old and disabled results matched after removing elapsed time. They passed 0/4; enabled recovery passed 4/4 with one replayed generation per case, retaining edits `[0, 2, 3]` and each original charge (total $0.073198). Exact source/test closure receipts also confirmed all four selected outputs passed the full 921-test suite, with 2,777 terminal events.

This check reused existing receipts: 12 simulated generation callbacks, 32 public receipt lookups and four full-suite lookups; zero new model calls, native runs or charges. It provides integration and compatibility evidence on one exposed case, not live latency, savings or generalization evidence. Raw replay receipts remain private, so hashes alone do not independently prove execution.

If removing existing edits cannot recover a passing artifact, the cascade can instead try [one verified cheap repair before a strong fallback](fusion-cheap-repair.md). That adds a model call and needs a separate cost ceiling.
