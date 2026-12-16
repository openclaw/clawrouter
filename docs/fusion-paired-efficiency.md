# Paired cost and latency evaluation

`summarizePairedEfficiency` adds total and median latency gates to the complete two-arm pairing rules in [paired cost replications](fusion-paired-cost-replication.md). It checks both the whole panel and each declared task. A fast task cannot hide a slow task, and repeated draws remain repetitions of the same task.

```js
import {summarizePairedEfficiency} from './scripts/fusion-paired-efficiency-summary.mjs';

const summary = summarizePairedEfficiency(records, {
  taskIds: ['codec', 'map'],
  repeats: [1, 2, 3],
  candidate: 'cascade',
  control: 'direct-strong',
  maximumCostRatio: 0.8,
  maximumElapsedRatio: 1.1,
});
```

Each record has the cost helper's fields plus a finite, positive `elapsedMs`. Include every failed draft, repair and fallback in the candidate's costs and measured duration. Freeze the timing boundary before execution and use the same boundary for both arms. For example, measure from credential setup through original/public verification, excluding deferred hidden evaluation for both arms. Alternate execution order to reduce cache and load bias; the helper does not perform timing or enforce this scheduling.

`localEfficiencyGain` requires every pair to pass, both actual and normalized cost ratios within the selected bound, and both total and median elapsed-time ratios within their bound. Every task and the aggregate must satisfy these conditions. Results preserve component costs, paired outcomes and timing ratios even when the gate fails.

The helper validates complete identities, costs, verdicts, positive timing, finite timing sums and thresholds. It does not authenticate measurements, establish source freshness, estimate statistical confidence or qualify production use. Source provenance, exposure status, execution receipts and accounting remain separate evidence. A small panel passing this gate is a development result.
