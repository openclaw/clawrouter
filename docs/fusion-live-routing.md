# Live routing comparisons

`summarizeLiveRouting` summarizes independently executed `direct-strong`, `cascade`, and `routed` arms. Every task and repeat must have exactly one measurement for each arm. It rejects missing/duplicate cells, invalid verdicts, nonpositive durations, invalid costs and overflowing totals.

```js
import {summarizeLiveRouting} from '../scripts/fusion-live-routing-summary.mjs';

const result = summarizeLiveRouting(records, {
  taskIds: ['task-a', 'task-b'],
  repeats: [1, 2, 3],
});
```

Each record contains `task`, `repeat`, `arm`, `passed`, `costMicros`, `normalizedMicros`, and `elapsedMs`. Costs are integer microdollars; normalized cost prices cached input at the declared uncached tariff. Use the same timing boundary for all arms, including routing and visible verification. Record both completed and failed operations with [terminal operation timing](fusion-operation-timing.md). An incomplete operation is not a completed outcome: preserve its failure and spending separately, and do not feed an incomplete grid to this summary. Select artifacts using visible checks; grade hidden checks after all selections.

The caller must establish that arms actually ran independently and that their measurements, verdicts and costs match durable receipts. This numeric helper cannot prove execution provenance, task independence, unbiased sampling, randomized assignment or comparable measurement boundaries.

The fixed `routedGain` gate requires every outcome across all three arms to pass, routed aggregate actual and normalized costs at most 80% of strong-only costs, and routed total and median times at most 110% of strong-only times both overall and within every task. Per-task cost ratios remain visible; they are not separate acceptance gates. Medians use the lower middle observation for even counts. This is a descriptive benchmark gate, not statistical significance or production qualification; `productionQualified` is always false.

The cost-matched mixture uses one task-independent probability of choosing strong-only instead of uniform cascade. It matches the observed routed total separately on actual and normalized costs, then reports expected total passes and elapsed time. It does not run a randomized control, interpolate a median, or predict parallel throughput. Equal arm costs and budgets outside the mixture range are reported explicitly. A negative routed-minus-expected time means the observed routed total was faster than that descriptive mixture expectation.

Unlike [shared-outcome replay](fusion-routing-mixtures.md), routed rows must come from separate executions. Rotating arm order within task can reduce order imbalance but does not remove shared-host or provider-load effects. Repeating a few exposed tasks does not establish performance on unseen requests.

A [complete live replication](fusion-live-routing-results.md) records independent routed calls and all terminal timings, including its failed per-task latency gate.
