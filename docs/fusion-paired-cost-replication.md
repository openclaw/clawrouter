# Summarizing paired cost replications

Use `summarizePairedCostReplications` from `scripts/fusion-repeatability-summary.mjs` for a two-arm study with declared tasks and repetitions. Repeating one task five times remains one unique task.

```js
import { summarizePairedCostReplications } from './scripts/fusion-repeatability-summary.mjs';

const summary = summarizePairedCostReplications(records, {
  taskIds: ['codec'],
  repeats: [1, 2, 3, 4, 5],
  candidate: 'cheap-policy',
  control: 'direct-strong',
  maximumCostRatio: 0.5,
});
```

Provide exactly one record for each declared task, repetition and arm. Each record contains `caseId`, `repeat`, `arm`, `publicPassed`, `passed`, `costMicros` and `normalizedMicros`. Costs are nonnegative safe integers in microdollars; each sample's cost must include every contributing call, including rejected drafts and repairs. `passed` may be true only when `publicPassed` is true.

The helper rejects incomplete or duplicate pairs, undeclared identities, invalid verdicts, invalid costs and zero aggregate control-cost denominators. It sums costs for failed outcomes as well as passing ones. The result includes per-arm totals, paired outcomes, visible passes that fail full validation (`falseAccepts`), and cases where the control passes but the candidate fails (`controlWins`).

`localCostGain` requires every paired outcome to pass, with both recorded and cache-normalized candidate costs no greater than the selected fraction of control costs. It is a local summary rule, not a statistical significance test or a production qualification. The helper does not authenticate caller-supplied outcomes or prices, check source exposure, or measure latency. Keep the execution protocol, native evidence and accounting audit alongside the summary.
