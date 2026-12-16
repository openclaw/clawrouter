# Terminal operation timing

`measureFusionOperation` records an operation's terminal duration before returning its result or rethrowing its failure. This prevents ordinary verification exceptions from silently dropping the surrounding measurement.

```js
import {measureFusionOperation} from './scripts/fusion-operation-timing.mjs';

const result = await measureFusionOperation(
  () => runVerifiedWorkflow(options),
  event => writeTimingReceipt({sampleId, ...event}),
);
```

The required recording callback receives a frozen `{status, elapsedMs}` object. Status is `completed` when the operation resolves and `failed` when it rejects. Completion does not mean the candidate passed verification: an operation returning `{passed: false}` still resolved. The helper awaits the recorder before settling and never invokes the operation a second time.

The default clock is `performance.now()`. Tests may supply `{now}` as a third argument. Duration covers the operation, excluding recording latency. Both clock readings and their difference must be finite, and elapsed time cannot be negative. Declare this boundary before comparing policies.

When recording succeeds, the original value or rejection is preserved, including a primitive or `undefined` rejection. A clock or recorder failure after execution produces `FusionTimingError`. Its `phase`, `operationStatus` and `elapsedMs` distinguish a measurement failure from an unexecuted operation. The aggregate retains both errors when the operation and measurement fail. A completed operation followed by recorder failure may already have incurred charges: consult the independent usage ledger before deciding what remains to run.

The recorder is a trusted caller callback, not an inference tool. The helper adds no retry, timeout or cancellation behavior. Pass cancellation to the operation through its existing API. It cannot record after a killed process, recover a missing historical clock value or make an interrupted multi-process run into one completed latency sample. Missing measurements must remain explicitly missing.

Only status and duration are passed to the recorder. Operation values and errors are not included in timing events. If inspecting an aggregate error, keep application data out of routine logs.
