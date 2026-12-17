# Scoped repair: mapping development results

A small-model repair workflow matched the strong-model control on one GoZero
integer-validation task. The sealed pair passed 2,085 original tests and the
canonical regression in full-repository grading. Its estimated workflow cost
was 57.5% lower, including discovery. This is one-task development evidence;
it does not establish a production routing gain.

## What was tested

The [original issue](https://github.com/zeromicro/go-zero/issues/1958) asks that
integer option constraints reject disallowed values. Both arms received the
same issue, public requirements, source windows, repair opportunity and tests.
The small arm used Luna-low; the original control used Sol-medium. Each could
make one bounded repair and then fall back to a fresh Sol-medium request.

The opt-in recipe combines these existing interfaces:

```js
const handoff = createDiscoveryRepairPlan({
  selection, files, sourceRevision, readOnlyPaths,
  workerModel: 'openai/gpt-6-luna',
  reasoningEffort: 'low',
  readOnlyContext: 'selected-windows',
  maxSourceBytes: 131072,
});

const result = await runGatewayScopedRepair({
  ...handoff,
  transport, pricing, ledger, trialId, instruction, verify, expectedTests,
  fallbackModel: 'openai/gpt-6.1-sol',
  reasoningEffort: 'medium',
  editFormat: 'line-range',
  preserveLineBoundaries: true,
  workerRepairModel: 'openai/gpt-6-luna',
  workerRepairReasoningEffort: 'low',
  workerRepairSource: 'candidate',
  maxWorkerRepairs: 1,
  repairWorkerOnAdmissionFailure: true,
  repairWorkerOnCompileFailure: true,
  repairWorkerOnTestFailure: true,
});
```

`verify` must distinguish incomplete execution from conclusive failure and
return bounded, source-specific repair feedback. A public pass alone does not
establish full or canonical acceptance. Discovery bindings retain the full
editable originals; only read-only context is narrowed. Boundary preservation
completes line separators, not semantic edits. Defaults remain unchanged.

## Results, including failed cost targets

These are catalog-based gateway client estimates from reported usage, not
provider invoices. Each arm includes $0.001611 for discovery in a standalone
workflow comparison. Discovery actually ran once and was reused. Costs include
failed model attempts; verification compute is not priced here.

| Pair | Control effort | Cheap / control calls | Cheap estimate | Control estimate | Reduction |
| --- | --- | ---: | ---: | ---: | ---: |
| Initial | medium | 2 / 1 | $0.004149 | $0.016945 | 75.5% |
| Confirmation 1 | medium | 2 / 1 | $0.003546 | $0.004838 | 26.7% |
| Confirmation 2 | medium | 2 / 1 | $0.003526 | $0.005338 | 33.9% |
| Boundary preservation 1 | medium | 1 / 1 | $0.001822 | $0.004288 | 57.5% |
| Boundary preservation 2 | medium | 1 / 1 | $0.001832 | $0.004228 | 56.7% |
| Low-effort control 1 | low | 1 / 1 | $0.001832 | $0.015315 | 88.0% |
| Low-effort control 2 | low | 1 / 1 | $0.001760 | $0.003328 | 47.1% |

The two medium-effort confirmations missed the declared 50% observed-cost
reduction target. Enabling line-boundary preservation for both arms removed
the cheap arm's compiler-repair round in the following two pairs. Their
repair-cache-neutral cost reductions were 83.8% and 83.7%, with discovery kept
at its observed cost.

The two subsequent pairs changed only the control worker/repair effort to low
and reversed execution order. Both arms passed the original/public/canonical
package checks, but the second pair missed the same 50% observed-cost target.
The two-pair low-effort comparison therefore did **not** meet that target.
Repair-cache-neutral reductions were 81.9% and 83.1%, with discovery kept at
its observed cost; cache state materially changes the observed comparison. No additional repeats were added after seeing this. Discovery usage receipts
were not retained, so fully cache-neutral workflow ratios are unknown; see
[cost accounting](cost-accounting.md).

## Qualification and limits

All seven pairs passed 349 original package tests, 30 public cases and the
canonical package regression. The first boundary-preserved pair also passed
full-repository original, public and canonical grading in
[run 49954222112](https://github.com/openclaw/clawrouter/actions/runs/49954222112),
on head `be8b8c0b08711e5eef97ef0c3478dc0f434d22fb`. The second pair produced
byte-identical candidate files; the later low-effort candidates include new
file hashes and have package-only qualification so far.

The hosted run completed two source qualification rounds, negative/reference
and accept-all/reject-all public controls, then both sealed candidate arms.
Its 18 receipts and eight source pins reconciled. Source-bound test identity
normalization preserves all original tests; raw random-name identity checks
alone did not qualify. This report reconciles the source-bound driver's result;
it is not independent regrading. The earlier
[Go 1.21 run](https://github.com/openclaw/clawrouter/actions/runs/49953083022)
failed two original standard-library compatibility tests before candidate
grading. The corrected run used the snapshot's Go 1.17.5 toolchain without
changing or excluding those assertions.

The evaluator saw the canonical test after the initial pair. Actor prompts
remained unchanged and never received it. Repeated draws of this task do not
count as new tasks. Latencies and hash-bound aggregate evidence are in the
[machine-readable report](../../benchmarks/fusion/gozero-options-development-report.json).
Worker timings include local verification but exclude shared discovery and
later canonical grading. Full qualification and model inference are separate
costs. A frozen, broader task cohort is needed before changing default routing.

The next [gist-deletion task](gist-development-results.md) cost more and failed
canonical compilation. It did not reproduce this task’s gain.
