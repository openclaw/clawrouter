# Verified refinement of a passing artifact

`runVerifiedRefinement` in `scripts/fusion-verified-refinement.mjs` optimizes an
existing artifact while retaining the best verified result. It checks the
baseline first, runs a fixed sequence of at most eight model attempts, and
replaces the current artifact only when the candidate passes verification,
does not worsen any reported quality metric, and improves at least one metric.
Lower values are better. Equal results and tradeoffs keep the current artifact.

```js
import { runVerifiedRefinement } from './scripts/fusion-verified-refinement.mjs';

const result = await runVerifiedRefinement({
  artifact: passingCandidate,
  initialCostMicros: candidateCostMicros,
  attempts: [
    { id: 'allocation-refinement', model: smallModel, maxCostMicros: 25000 },
  ],
  budgetMicros: 25000,
  invoke: modelAdapter,
  verify: async ({ artifact, signal }) => {
    const tests = await checkCorrectness(artifact, signal);
    if (!tests.passed) return { passed: false, feedback: tests.feedback };
    const profile = await measureAllocations(artifact, signal);
    return { passed: true, quality: profile.allocations, feedback: profile };
  },
  signal,
});
```

The verifier receives `{ artifact, stage, id, model, signal }`. Baseline
verification uses `stage: 'baseline'` with null ID and model. Candidate checks
use `stage: 'candidate'`. Return `{ passed, quality, feedback? }`; passing
verdicts require one to sixteen finite nonnegative numbers. Their dimension
and meaning must stay fixed across the run. Failed verdicts need no quality
vector. Include all correctness, output-equivalence and performance
qualification checks in the verifier; a lower number alone proves none of them.
Hidden evaluation results must not guide an experiment's selection or feedback.
For code artifacts, also compile the production library independently of the
augmented test package. A test build alone can admit accidental dependencies
on declarations that exist only in fixture files.

The adapter receives `{ id, model, maxCostMicros, baseline, feedback, signal }`.
`baseline` contains the current verified artifact and its verification result.
`feedback` is the preceding attempt's verdict, or the baseline verdict before
the first attempt. A rejected candidate never becomes the next baseline.
Return `{ artifact, costMicros }`; explicit `artifact: null` is an unusable
candidate and may include a cloneable `feedback` value. It remains charged.

Set `includePreviousAttempt: true` to give the adapter a cloned `previousAttempt`
alongside the verified baseline. It is `null` on the first call, then contains
the preceding attempt's ID, model, cost, status, artifact and verification.
This lets a worker repair a rejected proposal using its actual source and
[counterexample feedback](fusion-counterexample-feedback.md). A failed or
non-improving proposal remains unverified input; it never replaces `baseline`.
An unusable proposal has `artifact: null`. This context is omitted by default,
is not added to step logs or final results, and retains only the latest attempt.
The adapter chooses how to present it and must return a complete candidate for
the usual verification and quality checks.

`budgetMicros` caps additional generation costs. The sum of all attempt bounds
must fit before the baseline is checked or any model is invoked. The adapter
must reserve its conservative bound before dispatch, report actual cost, and
honor cancellation. The helper does not make provider calls or manage a ledger.
`initialCostMicros` records already-incurred generation costs without charging
them again. The result reports new `costMicros`, `totalCostMicros` including the
initial cost, and the reserved `maximumCostMicros` for new attempts.

The result also includes the selected `artifact` and `verification`, original
`baselineQuality`, selected `quality`, `improved`, `steps`, and verification
`checks`. Steps distinguish `accepted`, `not-improved`, `failed-verification`
and `unusable`. `onStep` receives cloned step metadata without artifacts or
feedback. There is one baseline check and at most one check per attempt.

Invalid baseline or callback receipts, provider or verifier errors, observer
errors, and cancellation throw and stop subsequent calls. They do not silently
return the baseline or authorize retries. Preserve provider accounting outside
the helper when a call throws. `deadlineMs` defaults to 900000 and is capped at
1800000. The helper stops waiting even if a callback ignores cancellation;
only the adapter can cancel upstream work.

This is an opt-in caller-side primitive. It changes no router defaults or
Worker request path. The [allocation study](fusion-allocation-refinement.md)
provides one development example: a recovered cheap-model candidate reduced
allocations while preserving the qualified tests. The library test replays
that report's recorded verdicts and costs without calling models or rerunning
native measurements. It validates selection and accounting, not transfer to
fresh tasks or production performance.

A [prospective Mapstructure study](fusion-mapstructure-evaluation.md) measured
transfer to another source and documented an additional compatibility failure
that the frozen verifier missed.

The [Mergo transfer study](fusion-mergo-refinement.md) found allocation gains
that failed added aliasing and callback checks. Its unchanged baseline remains
the qualified result; passing the initial suite did not establish equivalence.
