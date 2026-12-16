# Combine qualified visible test suites

`combineVisibleStages` builds one native-test input from an already-qualified original suite and public acceptance suite. This lets a caller compile and launch the visible tests once instead of separately for each suite. It does not execute tests or alter Worker defaults.

```js
import {combineVisibleStages} from '../scripts/fusion-visible-suite.mjs';

const stage = combineVisibleStages([originalStage, publicStage]);
```

Each stage supplies an `id` (`original` or `public`), `files` (`path` and `content`), `names`, `expectedPaths`, and optional `expectedSkippedTests`. Shared paths must contain identical bytes. Conflicting sources and duplicate top-level test names are rejected. The result retains both test sets, the union of expected source paths and declared skips, and copied file objects. Replacement candidate source must then be applied to that combined input exactly as it was to each separate input.

Only pass trusted, previously qualified visible stages. The helper neither parses source nor proves that a fixture is public. It accepts exactly the two visible stage identifiers and rejects an explicitly hidden public stage; callers must keep hidden files out of both supplied inputs and out of the resulting invocation. Run hidden grading separately after selection. Validate the complete returned source closure, all top-level test completions, expected skips, package terminal event and exit status before accepting a candidate.

Combining suites can change initialization, `TestMain`, global-state interactions, names and import availability. Qualify the exact task, source revision and fixtures against separate execution before enabling this optimization. A combined compile failure rejects the candidate; it does not establish which separate suite would have failed. A passing combined suite must establish that every original and public test completed as required. This is an opt-in benchmark optimization, not a general substitution for isolated suites.

The [local qualification and timing result](fusion-visible-suite-results.json) preserves comparisons on the three exposed routing tasks. It is not an end-to-end model-routing or production qualification. Source versions and reference patches remain in the [routing qualification](fusion-routing-holdout.md).

## Local measurement

The combined suite matched all 34 expected accept/reject outcomes: 28 saved model candidates, three passing reference implementations and three deliberately wrong implementations. The rejected model draft remained rejected. A separate zero-model-call timing run warmed both execution paths and alternated their order for three repeats per task. All timed checks passed.

| Task | Separate median | Combined median | Median reduction |
| --- | ---: | ---: | ---: |
| structtag | 1,482 ms | 758 ms | 48.9% |
| varint | 1,481 ms | 823 ms | 44.5% |
| backoff | 1,751 ms | 984 ms | 43.8% |

The prospective local gate required at least 15% improvement in both median and total verification time on every task. It passed. Measurements include native verification, source-closure/receipt validation and receipt writes; shared workspace setup and the final timing-record write are excluded. The timing run used 36 native invocations including warmups. Qualification used another 34; neither used model calls.

This compares cached calibration code on one shared host and pinned runtime. It does not predict how much model-call latency or total request latency will improve. The earlier [live routing replication](fusion-live-routing-results.md) still fails its per-task latency gate. Requalify suites after source, fixture, toolchain or execution-contract changes.

A [five-repeat live routing comparison](fusion-combined-routing-results.md) uses this verifier for every arm and reports the strong-baseline gate alongside uniform-cascade and cost-matched controls.
