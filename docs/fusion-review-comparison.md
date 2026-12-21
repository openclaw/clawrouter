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

## Preserve an already passing review input

The caller-side `runDirectReviewWorkflow` helper accepts `retainPassingOnRegression: true`. Use it when a caller has a passing patch and wants to try another edit. If the final edit is non-null and fails a compiler or runtime check, the workflow can return the most recent patch that passed both. The selected verification accompanies that patch. In this mode `retainedFrom` identifies its stage, for example `initial` or `direct-review`, and is null when the final selection is the ordinary result.

```js
const result = await runDirectReviewWorkflow({
  model, artifact: currentPatch, invoke, verify,
  retainPassingOnRegression: true,
  maxRepairAttempts: 0,
});
```

Retention requires artifacts and verification receipts with isolated backing memory. In this mode shared buffers and views over them raise an error before their contents can be retained. Retention happens at return. Repairs and follow-ups receive the actual latest attempt and its feedback. All attempted calls remain in `steps` with their own verdicts and costs. A null final artifact remains null, and provider, verification and cancellation errors propagate. Only the two required compiler/runtime booleans select a passing patch. Callers supply the public checks behind those booleans. The opt-in applies to this helper; existing comparison presets retain their original selection behavior.

A replay of the four pretty-bytes final edits selected using only the three public examples. The Llama counts-only edit fell from 3/3 public to 2/3. Returning its passing input preserved 18/19 upstream cases and 80/96 locale inputs, versus 1/19 and 16/96 for that final edit. Qwen's counts-only edit kept all three public checks and reached 19/19 and 96/96; the workflow returned it. This known-case replay checks selection behavior. [Original model outputs](../benchmarks/fusion/fixtures/large-writer-critic/UPSTREAM-LOCALE.md)

## Keep improvements on named public checks

`runPublicCheckCascade` in `scripts/fusion-verified-workflow.mjs` accepts an original text artifact, one or two model IDs and caller-provided generation and verification adapters. Each writer sees the original text. Use the same ID twice for a same-family retry. The verifier returns a mapping from stable check IDs to booleans, or `null` for an unexecutable candidate. The original must yield a measurable panel.

```js
const result = await runPublicCheckCascade({
  artifact: originalSource,
  models: [firstWriter, secondWriter],
  invoke: generateModule, // ({ model, attempt, artifact, signal }) => { artifact, costMicros }
  verify: runPublicChecks, // ({ artifact, signal }) => ({ lineEndings: true, emptyLines: false })
});
```

A replacement must pass at least one more check while preserving every prior pass. Ties retain the earlier artifact. A fully passing original uses zero model calls. A fully passing first draft skips the second writer. A null generation or unverifiable draft leaves the retained artifact available for the next decision. Callback errors propagate. Callers own admission, isolation and provider accounting. Report an unknown charge as `costMicros: null`; one unknown makes the total unknown. The result records each attempted writer and charge, the selected attempt (zero denotes the original) and its check results.

Set `reportCheckChanges: true` to include `checkChanges` on each dispatched step. Its `gained` and `lost` arrays list check IDs relative to the artifact retained **before** that attempt. An empty pair means the verdicts tied. A null value means the writer returned no artifact or the verifier returned no verdict. This option adds no verification or model calls. It returns the IDs to the caller in memory.

In the [binary-search replay](../benchmarks/fusion/fixtures/quixbugs-public-checks/README.md), Llama fixed one public input and regressed another. Qwen then gained the missing pass against the retained original. The per-step report distinguishes that trade from an unchanged result.

On the [three-repository replay](../benchmarks/fusion/fixtures/prospective-writer-critic/VERIFIED-RETRY.md), this rule preserved 32/36 upstream cases with one Llama draft per repository. Returning the same drafts unconditionally preserved 18/36. Thirteen of the fourteen additional passes came from retaining the original after a missing draft. Both policies solved parse-ms.

For a runnable caller with catalog pricing, durable reservations and a trusted local verifier, see [Check an existing text answer](fusion-checked-text-cli.md).
