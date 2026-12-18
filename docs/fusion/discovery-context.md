# Read-only discovery context

## Joint initial draft for a fixed scope

For an existing-file task, `runGatewayScopedRepair` accepts
`initialStrategy: 'joint'`. The file CLI accepts the same setting under
`options.initialStrategy`. The default remains `'scoped'`.

Joint mode sends one initial request containing every editable file and all
provided read-only context. All workers must name the same pinned model and
effective reasoning effort; that shared configuration supplies the draft.
`fallbackModel` still supplies the separate fallback if the draft fails.
The initial request is recorded as `fusion-joint` in phase `initial` and uses
the same admission, complete verification, deadline and spend ledger.
The API's `initialOnly: true` disables fallback for a single-draft comparison.

Joint mode rejects per-worker `readOnlyPaths` or `sourceWindows`, heterogeneous
models or reasoning efforts, worker repair options, and resumed candidates.
The CLI also rejects joint mode with discovery or a mentor. These combinations
need explicit semantics before they can be supported. Anchored, line-range and
full-file output retain their existing limits and verification requirements.

Use this as a direct baseline when evaluating the extra cost of multiple
workers. Fewer calls alone do not establish a correctness or latency gain.

`createDiscoveryRepairPlan` sends full read-only files by default. For large
files, opt into the line ranges already chosen by source discovery:

```js
const plan = createDiscoveryRepairPlan({
  selection, files, sourceRevision, readOnlyPaths, workerModel,
  readOnlyContext: 'selected-windows',
});
```

Each excerpt identifies its original line range and labels every line with its
absolute source number. The handoff retains complete editable files, including
for fallback requests. Its binding includes the original source manifest and a
hash of the rendered read-only context. Execution and verification still use
the original full snapshot.

`maxSourceBytes` counts full editable sources plus the rendered context,
including labels. Transport limits separately include JSON and prompt overhead.
A source budget alone does not guarantee a request fits the transport limit.

This addresses a mapping-task preflight that exceeded the 128 KiB request limit
when full read-only files were included. Using its selected windows produced
17,565-byte worker and 39,861-byte fallback requests. The option remains opt-in;
these sizes are evidence from that task, not a general compression guarantee.

## Bounded additional repair rounds

A verifier that proves compilation succeeded but an affected executable failed
during startup before its assertions could run can return
`{kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0}`.
This rejection receipt certifies zero assertions; keep any partial results from
other executables in the native evidence. It never accepts a partial test run. Timeouts, cancellation,
missing package completion and harness errors must still produce incomplete
verification. Successful candidates still require the complete assertion count.
Runtime failures use the existing `repairWorkerOnTestFailure` option for bounded,
path-owned repair feedback; `repairWorkerOnCompileFailure` does not enable them.
Without repair, the normal fallback applies. `initialOnly` retains the failed
candidate and its zero-assertion receipt without another model call.

`runGatewayScopedRepair` accepts `maxWorkerRepairRounds` from 1 through 3.
The default is 1. `maxWorkerRepairs` still limits the number of files repaired
in each round; it does not count rounds. Existing repair-enabling flags remain
required.

An additional round requires fresh, conclusive compiler or test feedback from
the preceding verification. Missing feedback, rejected edits or an exhausted
round limit lead to the existing single fresh fallback. Invalid or incomplete
feedback still stops the run. Extra rounds neither
relax the ledger nor extend the overall deadline. Each request must pass size
and quote checks and reserve its cost before dispatch.

With `workerRepairSource: 'candidate'`, each round receives the latest verified
failed candidate and uses that candidate's line coordinates. Accepted changes
are rebased onto the original snapshot before whole-task verification. With
`'original'`, coordinates stay on the original source and the request includes
the most recent worker response plus the new feedback. Sibling file ownership
and read-only context stay unchanged.

Set `workerRepairOriginalContext: true` with candidate-source repair to include
read-only numbered source from the frozen original for the assigned file. This preserves visibility of deleted declarations and original API types.
Original line numbers stay separate from candidate coordinates; edits still
target only the current candidate. Original context uses the worker’s initial
`sourceWindows`, or its full original file when those are absent. Repair feedback
windows in candidate coordinates never limit or renumber that original context.
Peer files are not added.

The option defaults to false and is available through the API and CLI options.
It requires `workerRepairSource: 'candidate'`. The serialized original context is limited
to 32 KiB; an oversized comparison or provider request stops before reserving
the repair call. The extra context is included in the normal request quote.
Initial requests and admission-failure repairs retain their existing context.

The first repair retains the existing request IDs and `worker-repair` phase.
Later rounds use unique request IDs and phases such as `worker-repair-2` for
accounting and verifier observations. This option enables experiments; it does
not establish a benchmark or production gain.

The first [prospective template trial](template-repair-rounds-results.md) did not
establish an efficiency or correctness gain from extra rounds.

The [terminal-width comparison](terminal-provider-results.md) keeps a stronger
public probe, native-provider failures and full-suite acceptance separate.

The [two-file branch README comparison](branch-repair-results.md) qualifies both
workflows while retaining the complete cache-neutral cost target miss.

The [prospective HEAD response comparison](head-response-results.md) records
a cheaper pair that fails canonical acceptance because of HEAD404 semantics.

The [four-case prospective CLI follow-up](prospective-cli-results.md) retains
canonical failure, verifier interruption and baseline rejections in its results.

## Repairing the joint fallback

Set `repairFallbackOnFailure: true` to permit one correction of an admitted
joint fallback that fails conclusive verification. The verifier must return
`fallbackRepair: {feedback}` with nonempty public feedback of at most 12,000
UTF-8 bytes. Missing feedback produces no additional call. The default remains
disabled.

The correction uses the fallback model, original editable scope, original
coordinates and read-only context. Its prompt includes the rejected fallback
response and the new feedback. A successful correction must pass the same
verification; a failed correction ends the run. Feedback from that final check
cannot start another correction.

The extra call uses the existing deadline and requires its own size check and
budget reservation. Its `fusion-fallback-repair` request ID and `fallback-repair`
phase distinguish the cost from the first fallback. Include both calls when
comparing whole-workflow cost. Refusal, incomplete verification and unknown
usage retain their existing stop behavior. This option does not establish a
quality or cost gain.

## Resuming an initial candidate

`runGatewayScopedRepair` accepts an optional
`resumeInitialCandidate: {files, expectedDigests}` with an explicit
`workerRepairSource` of `'candidate'` or `'original'`. Candidate mode edits the
verified draft. Original mode asks the assigned worker for a replacement using
the frozen file and the diagnostic from the saved draft. The first correction
for that worker has no prior assistant message. Both modes require the exact editable-file roster,
matching content hashes and the normal edit size limits. Original sources,
their hashes and read-only context remain the inputs to the workflow.

The invocation verifies the saved candidate before making any model call. A
passing candidate costs no new calls. A conclusive failure can use the existing
configured correction rounds; the fallback still starts from the frozen
original sources. Invalid verification, refusal, cancellation and unknown usage
retain their existing stop behavior.

This option resumes an initial draft, not an arbitrary point in a previous
repair sequence. The caller must preserve the prior attempt and its spend;
`costMicros` and `attempts` count only calls made by this invocation. Carry prior
spend into the ledger and include it in any complete workflow comparison. The
result's `resumedInitialCandidate` field records the saved content hashes,
without inventing a provider response or replaying a billing receipt.

The [visibility recovery comparison](visibility-recovery-results.md) exercises
initial-candidate recovery and records both savings and failed canonical gates.
[Baseline failure contracts](baseline-failure-contracts.md) provide separate
preservation evidence without changing strict qualification.
