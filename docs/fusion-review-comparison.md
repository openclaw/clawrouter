# Compare cross-model review with self-review

`compareReviewPolicies` is a caller-side experiment controller. It compares a strong model reviewing a cheap draft with cheap self-review and strong self-review. Giving the strong baseline its own review avoids comparing a two-call policy only against a one-call model.

A completed comparison uses five physical calls:

1. One cheap draft and one independent strong draft, each publicly verified.
2. Strong review of the cheap draft.
3. Cheap review of the same cheap draft.
4. Strong review of the strong draft.

Reviews run even when a draft passes public checks. Both reviewers of the cheap draft receive the same artifact and public feedback. If a draft is unusable, its review slot becomes one admission retry using the original task and rejection feedback. That outcome is labelled `admission-retry`; it must not be counted as a review rescue. A review that fails public checks is recorded and charged. If its prefix passed, the controller retains that verified prefix; otherwise the failed review remains the selection. No extra model call is made.

```js
import {compareReviewPolicies} from '../scripts/fusion-review-comparison.mjs';

const result = await compareReviewPolicies({
  models: {cheap: cheapModel, strong: strongModel},
  prefixOrder: ['strong', 'cheap'],
  order: ['cheap-review', 'strong-review', 'cross-review'],
  invoke,
  verify,
  signal,
});
```

`invoke` receives `branch`, `stage`, `model`, `artifact`, `feedback` and `signal`. It returns a structured-cloneable `artifact` (or `null`), a nonnegative integer `costMicros`, and optional rejection feedback. Draft calls have a null artifact. Review calls supply the existing artifact; admission retries supply a null artifact and the rejected prefix's verification feedback. The adapter owns original source context, request formatting, conservative budget reservation and provider cancellation.

`verify` receives the proposed artifact, branch, stage, model and signal. It must return boolean `runtimePassed` and `compilerPassed`, plus optional public feedback. Initial review verification reuses the prefix's receipt instead of executing it again. Full or hidden grading belongs outside this controller and should start only after the experiment has fixed every selection.

The result contains `drafts`, `branches`, `physicalCalls` and `physicalCostMicros`. Each branch reports its mode, selected `artifact` and `verification`, public verdict, `retainedPrefix` flag, raw review `result`, tail cost and time, and prefix-inclusive cost and time. Physical spending counts both initial drafts once; branch attribution includes the shared prefix again for each policy. Neither the five outcomes nor their attributed costs are independent observations that can simply be summed.

One shared deadline bounds the comparison; errors stop later calls. Callers must honor the signal and settle their own outstanding operations before releasing resources. The controller makes no network calls itself and changes no Worker or routing defaults.

## Qualified challenger inputs

Before using this controller for paid comparisons, the [challenger qualification](../test/fixtures/fusion/challenger-panel-qualification.json) rechecked three existing tasks: embedded CLI validation in Kong, recursive formatting in repr, and commented-value rendering in TOML. All six reference checks passed; all three originals compiled and failed public tests.

The public/full source projections and existing prompt context were preserved. Kong includes its previously omitted original `build.go`; repr includes its original regression test file. These are already-exposed development tasks, not new holdouts. Nine native checks and receipt replay establish current fixture validity, not new model performance or a collaboration gain. No model calls were made for qualification.

Raw qualification receipts remain private; the published hashes identify them but do not independently authenticate execution.

The [three-source smoke result](fusion-challenger-review.md) reports the first fresh comparison with these qualified inputs and its failed continuation target.
