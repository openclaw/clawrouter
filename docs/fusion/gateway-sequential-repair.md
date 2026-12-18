# Sequential gateway workers

`runGatewaySequentialRepair` connects ordered workers to the gateway transport,
spend ledger and scoped edit admission. Each stage owns one editable file. All
other editable files are read-only context, including the actual output of prior
verified stages. External context files stay read-only throughout.

Use the [optional sequential fallback wrapper](sequential-fallback.md) when a
conclusive rejection should permit one fresh whole-task model call.

Provide the usual `transport`, `pricing`, `ledger`, `trialId`, `task`, `originals`
and `expectedDigests`, plus an ordered `stages` array and a native `verify`
callback. Every editable path must occur exactly once in the stage list.

```js
stages: [
  { id: 'library', path: 'src/library.ts', model: 'provider/model-a',
    instruction: 'Update the shared API. Preserve existing callers.', expectedTests: 30 },
  { id: 'caller', path: 'src/caller.ts', model: 'provider/model-b',
    instruction: 'Use the supplied shared API to implement the feature.', expectedTests: 40 },
]
```

The verifier receives the complete candidate file array and
`{stage, index, final, phase, signal}`. Return the normal scoped-verifier receipt:
`{valid: true, passed, compilerPassed, assertions}`. Compiler evidence is required
for every stage. Intermediate checks must prove the behavior the next worker
will consume, alongside existing regression checks. Compilation or unchanged
legacy tests alone can accept a no-op or an unused declaration. Final checks
must establish the complete requested behavior. A conclusive
compile or startup failure may use the existing `compile-failed` or
`runtime-failed` receipt shape. Incomplete verification stops execution.

All stages undergo static preflight before the first model call. Source digests,
file ownership, model pins, instruction limits, request schemas, context windows
and quotes are checked. Each actual stage prepares and quotes again using the
latest verified artifact. Changed context can still exceed a request limit or
budget later; the adapter stops and retains already incurred charges.

Each admitted artifact is verified once. The receipt is bound to the full
artifact hash before the ordered workflow accepts it. A failed stage prevents
later calls. `publicPassed` is true only after every stage passes, and
`completedStages` counts successful stages. `workerResults` retains scoped
admission, verification and cost details; `preflights` contains static request
hashes and quotes. These templates do not promise a complete workflow cost cap.

The shared ledger reserves and settles every actual call. Unknown charges remain
reserved and block later work. Cancellation stops new stages; the adapter drains
started provider/accounting work and native verification before returning.
Verifier implementations must honor their abort signal or finish their work.
Do not reuse a ledger for new work until this promise settles.

Optional common edit settings match scoped repair: `editFormat`,
`relocateUniqueSearch`, indentation recovery, `recoverSearchLabels`,
`preserveLineBoundaries` and `goImportInspections`. Import inspections are limited
to editable paths and passed only to the owning stage. Token limits and reasoning
effort can be set globally or per stage; source windows are per stage. Other
workflow strategies, retries, discovery and mentor options are rejected.

This is an opt-in JavaScript adapter. The [sequential CLI job](sequential-cli.md)
exposes the same stage contract; gateway defaults do not change. Benchmark complete accepted tasks against a joint draft before
claiming a benefit from the extra calls.

## Recorded-response qualification

The [replay report](../../benchmarks/fusion/sequential-gateway-replay.json) binds
six saved model responses from the draft-submission task to their exact request
hashes. The adapter reproduces the actual intermediate source handoff and each
call's historical cost without issuing new model calls.

The verifier checks artifact-bound native receipts: existing 106-test library
receipts and fresh final-artifact runs performed before replay. Each final run
tests all 119 assertions, including
the post-experiment recovery probe. Pairs 1 and 3 pass. Pair 2 fails the two draft
recovery cases and their parent, and the adapter rejects the result. Its original
115-test score remains recorded separately. Every stage is verified once; an
intermediate pass never becomes final acceptance.

This establishes adapter behavior on recorded outputs. It does not establish a
new model quality gain or change the earlier joint-versus-sequential comparison.
