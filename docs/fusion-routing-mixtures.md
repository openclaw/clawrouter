# Cost-matched random routing baseline

A router beating “always strong” does not show that its decisions beat a query-independent model mixture. The October 2026 preprint [Dynamic LLM Routers are Often Misguided](https://arxiv.org/abs/2610.02762) motivates comparing against random routing at matched cost. [CRE-Router](https://arxiv.org/abs/2606.27457), revised December 10, also emphasizes fitting routing to measured deployment costs and latency. Their published results do not validate ClawRouter's policies.

`summarizeRoutingMixtures` evaluates a frozen task-level routing rule from complete paired outcomes. It reuses the recorded candidate and control outcomes. It performs no model calls and makes no production or statistical-significance claim.

```js
import {summarizeRoutingMixtures} from './scripts/fusion-routing-mixture-summary.mjs';

const result = summarizeRoutingMixtures(records, {
  taskIds: ['task-a', 'task-b'],
  repeats: [1, 2, 3],
  routes: [
    {caseId: 'task-a', arm: 'cascade'},
    {caseId: 'task-b', arm: 'direct-strong'},
  ],
  routingOverheads,
});
```

Records use the [paired-cost schema](fusion-paired-cost-replication.md), plus positive `elapsedMs`. Declare exactly one route per task before observing evaluation outcomes. Each repetition uses that task's declared arm. Charge every contributing worker call, including failed cheap drafts and fallbacks, to its outcome.

Optional `routingOverheads` contains one `{caseId, repeat, costMicros, normalizedMicros, elapsedMs}` record per routed sample. Costs must be nonnegative safe-integer microdollars and elapsed time finite and nonnegative. Overhead is added only to the routed policy, leaving baseline arm measurements intact. If omitted, `routingOverheadIncluded` is false; do not interpret the output as an overhead-inclusive deployment estimate.

For each cost basis, the helper solves a single control-selection probability that matches the routed total cost. That probability applies to every query, irrespective of its task. Expected passing outcomes and total time follow from the empirical paired outcomes. Actual and cache-normalized costs are matched separately, potentially producing different probabilities. If the routed budget lies outside the two uniform arms' cost range, or both arms have equal cost, the helper reports that condition instead of inventing a match.

Latency `p50Ms` is the lower weighted empirical median of individual recorded durations. It is not an interpolation of the two arm medians and is not the distribution of sample medians over repeated randomized trials. For an even unweighted sample count this lower median differs from the average-of-two convention used by some other summaries.

`routedMinusExpected` reports differences in passing samples, total time and this latency quantile. Negative time means the routed policy is faster in this empirical comparison. These are counterfactual estimates using shared samples, not independent live replications. Freeze task selection, the rule, timing boundaries and cost conventions before evaluation; keep task-level failures and repeat the eventual live policy separately before any deployment claim.

The [held-out continuation](fusion-routing-holdout.md) applies this baseline while preserving the distinction between complete cost/correctness data and an interrupted wall-time measurement.
