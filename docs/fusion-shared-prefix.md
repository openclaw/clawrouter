# Compare repair policies from one shared draft

`compareSharedPrefix` is a caller-side experiment helper. It generates and verifies one draft, then compares cheap repair and immediate strong fallback from that exact starting point. This avoids confusing different initial model responses with differences in repair policy.

```js
import {compareSharedPrefix} from '../scripts/fusion-shared-prefix.mjs';

const comparison = await compareSharedPrefix({
  models: {draft: cheapModel, repair: strongModel},
  invoke,
  verify,
  order: ['repair-first', 'strong-fallback'],
  deadlineMs: 900000,
  signal,
});
```

The callback contracts match `runVerifiedWorkflow`. `invoke` receives an additional `branch` field: `prefix`, `repair-first` or `strong-fallback`. It must reserve budget before dispatch, return a structured-cloneable `{artifact, costMicros, feedback?}` receipt and honor the signal. `verify` receives the same branch label and returns the usual compiler/runtime verification receipt. The helper makes no provider or native-runner calls itself.

A passing prefix is reused by both branches without any further invocation or verification. After a failed non-null prefix, `repair-first` permits one cheap repair followed by one fresh strong fallback. `strong-fallback` permits one fresh strong call. A missing prefix skips cheap repair in both branches. Branch order is explicit and snapshotted before work starts, so experiments can alternate it. Models and artifacts are also copied to prevent mutation between branches.

The result distinguishes physical execution from attribution:

- `physicalCalls` contains only actual invocation callbacks, at most four. It contains model, stage, branch and cost, without raw prompts or completions.
- `physicalCostMicros` counts the draft once and each actual tail call once.
- `prefix` retains the initial verified workflow result.
- Each entry in `branches` contains its workflow `result`, `tailCostMicros`, `tailElapsedMs`, `attributedCostMicros` and `attributedElapsedMs`.

A branch's attributed cost includes the shared draft. Adding both attributed branch costs therefore double-counts that draft; use `physicalCostMicros` for experiment spending. Attributed time adds the measured prefix time to that branch's tail time. The tail includes the small controller overhead of replaying the cached prefix receipt. Passing prefixes have zero tail time. These are paired counterfactual measurements, not two independently executed end-to-end requests.

A single deadline and cancellation signal cover the comparison. Callback errors, invalid receipts and cancellation stop it; they do not authorize another branch. Callbacks must propagate cancellation to their underlying operations. The caller remains responsible for settling any in-flight provider charge when a callback throws or ignores cancellation. No partial cost total is returned on error.

Select branches using public verification only. Keep hidden grading separate until all selections are complete, and retain failed branches. This helper changes no Worker routing default or production configuration.

The [paired fresh-prefix study](fusion-paired-prefix.md) uses this helper with a separate direct-strong control and explicit physical spending.
