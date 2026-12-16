# Verified refinement of a passing artifact

`runVerifiedRefinement` in `scripts/fusion-verified-refinement.mjs` optimizes an
existing artifact while retaining the best verified result. It checks the
baseline first, runs an ordered plan of at most eight model attempts, and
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
initial cost, and the planned `maximumCostMicros` for new attempts.

Set `targetQuality` to an optional vector of acceptable maximum values, with the
same dimensions as the verifier's quality vector. The helper skips remaining
attempts once the current verified artifact meets every target component. A
baseline that already meets the target needs no model call. Rejected candidates
cannot satisfy the target, and target values are copied before callbacks run.
The default still runs every planned attempt.

```js
const result = await runVerifiedRefinement({
  ...options,
  targetQuality: [10, 34],
});
```

With this option, the result adds `stopReason` (`target-reached` or
`attempts-exhausted`) and `skippedAttempts`. The complete plan must still fit the
budget before baseline verification; `maximumCostMicros` remains that plan's
bound. Only invoked attempts contribute to actual cost. Choose the target from
available selection metrics before the run; hidden evaluation results must not
be used to set it.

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

The [initial Mergo study](fusion-mergo-refinement.md) found allocation gains
that failed added aliasing and callback checks. A [later repair](fusion-mergo-qualified-repair.md)
passed the expanded checks; its final Luna step added no quality improvement.
An offline replay of those recorded verdicts verifies that a declared target
would skip that step. It is a control-flow test, not a new model benchmark or
an actual refund of the earlier call.

The [Spew transfer](fusion-spew-refinement.md) reached its public allocation target
with one cheap-model call and skipped the second planned call. The selected
artifact also improved both held-out profiles and passed additional pointer/writer
checks. This validates bounded target stopping on another library; it does not
establish a multi-model advantage.

The [Spew continuation comparison](fusion-spew-marginal.md) starts Luna and Sol
from the same qualified seed and includes a Sol-from-original control. It separates
cheap refinement gains from the smaller marginal advantage of the mixed chain,
with exact patches, costs and warm measurements.

A [matched latency follow-up](fusion-spew-matched-latency.md) checks all five Spew
variants in balanced order within each process. It retains the cheap refinement
result while rejecting a latency-based promotion of the mixed path.

For noisy performance measurements, use the [paired comparison gate](fusion-paired-comparison.md) after correctness checks. It compares every declared control and profile in each run, rather than accepting a lower isolated timing sample.
