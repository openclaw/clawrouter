# Gateway repair with explicit file creation

`runGatewayFileRepair` is an opt-in gateway workflow for tasks that add files.
Use the existing `runGatewayScopedRepair` for its existing edit-only API.

Inputs include `task: { editPaths, createPaths }`, immutable `originals` and
`expectedDigests` for existing editable files, `sourceRevision`, the complete
source `inventory`, and its `creationContract`. Assign one `{ id, path, model }`
worker to each editable or creatable path, and pin all worker/fallback models in
the supplied gateway pricing object. The invocation uses the existing spend
ledger and gateway transport; it does not select a provider or allocate compute.

Each worker receives existing editable source with original line anchors or an
explicit absent creation path. Every response contains `edits` and `creations`.
A worker may operate only on its assigned path. The eight-operation allowance is
divided by task path order; total serialized operations remain bounded by the
creation admission contract. The response schema reserves one operation for each
required creation and permits existing-file edits only within the remaining
budget. A joint request with one creation therefore permits at most seven edits,
keeping both arrays within the shared eight-operation admission limit.
Existing source and absent targets are never
represented as interchangeable empty files.

The verifier receives the whole `{ files, edits, creations, creationContract }`
candidate, plus `{ phase, signal }`. It must return a complete verdict with
`valid`, `passed`, and exactly the configured `expectedTests` assertion count.
Explicit compiler failures use `kind: 'compile-failed'`, `passed: false` and zero
assertions. Missing/incomplete evidence stops execution. For native tests,
materialize this candidate with [the native workspace factory](file-workspace.md)
inside the verifier, then close that workspace after the test runner exits.
The caller owns sandboxing and test isolation.

Failed composition or verification invokes one fresh joint fallback. Optional
`repairWorkerOnFailure` enables corrections for rejected worker payloads or
verifier hints (`workerRepair: { path, feedback }`, or `workerRepairs`).
`maxWorkerRepairs` bounds corrected workers per round (default one).
`maxWorkerRepairRounds` bounds rounds from one through three (default one).
Set it to two to let a failed, admitted correction receive another targeted
correction before replacing the complete candidate through fallback. Additional
rounds require fresh hints from a complete failing verification; a rejected
correction or missing hints goes to fallback. Unchanged peers remain intact.
Each worker receives its latest response; saved batches are labeled as saved
only until that worker returns a real response. Later rounds use distinct
attempt IDs and share the original deadline and spend ledger.

Optional `repairPeerContext: true` also sends each repairing worker the current
admitted peer files, including new files. This is read-only, unverified context;
the worker still edits only its assigned path against the frozen original.
One snapshot is shared by every worker in a round, then refreshed after that
round finishes. Rejected peer batches are marked unavailable. The returned
`repairPeerSnapshots` records round numbers and hash manifests, not source text.
The complete augmented requests remain subject to the transport byte cap and
group reservation; an oversized round fails before any repair call is sent.

Optional
`repairFallbackOnFailure` enables one correction when failed fallback verification
returns `fallbackRepair: { feedback }`. Feedback totals are bounded to 12 KB.

Set `fallbackRepairSource: 'candidate'` to make that correction edit the current
candidate instead of the frozen original. The correction sees freshly numbered
existing files and the current creations, rather than the earlier patch text.
It must still return every creation as a complete file. Existing-file changes
are rebased onto the frozen originals and re-admitted under the same operation
and payload limits before full verification. Unchanged candidate files retain
their earlier edits. Admission metadata records the candidate source digests.
The default is `original`; checkpoint results mark this mode as
`jointCheckpoint.correctionContext: 'candidate'` when a checkpoint was supplied.
Corrections replace complete operation batches against the same frozen source
and absence contract. They cannot authorize new paths.

Every model call, including a rejected response or correction, passes through
reservation and settlement. Unknown costs retain reservations and stop the run;
refusals stop without retry. Successful results expose `candidate`, gateway cost
estimates, attempts, admission outcomes, and complete verification verdicts.
These are client estimates, not provider billing receipts.

This API supports anchored or line-range edits and original-coordinate corrections.
It does not enable source windows, automatic directory creation, or a production
routing default.

For a costed control on the same task, `strategy: 'joint'` skips every worker
call and sends one complete request to the fallback model. It uses the same
source contract, verifier, accounting and optional fallback correction.
`strategy: 'scoped'` is the default. Compare actual attempt costs; the joint
control's skipped initial phase has zero model calls and zero cost.

For joint repair of a saved candidate, provide `jointCheckpoint`:

```js
{
  sourceRevision,
  creationContractSha256: creationContract.sha256,
  expectedDigests,
  operations: { edits, creations },
}
```

Checkpoint edits use normalized anchors even when new answers use line ranges.
All declared creations must be present, and the complete batch must fit the
shared operation and payload limits. Source identity and original digests must
match. The workflow reconstructs the files and supplies them as admitted but
unverified context. New answers still use frozen original coordinates and must
pass admission and native verification; a checkpoint cannot supply a passing
result on its own. This option requires `strategy: 'joint'`.

Checkpoint context remains in the optional joint correction request and counts
toward request-byte limits and budget quotes. The result's `jointCheckpoint`
contains a digest and file-hash manifest, not file contents. Attribute the
checkpoint's prior generation costs separately; the result counts new calls.

If a correction exceeds the transport byte limit, the workflow first compacts
repeated checkpoint instructions and metadata while retaining all file text.
If that still does not fit, it retains only the checkpoint manifest. The latest
complete answer, original source and public feedback remain in the request.
`jointCheckpoint.correctionContext` records `compact` or `manifest` when this
happens. The reduced request must still pass normal preflight; no oversized
request is dispatched.

To continue saved work, supply `resumeInitialOperations` with `sourceRevision`,
`creationContractSha256`, `expectedDigests`, and `workers` containing each saved
`{ id, path, operations: { edits, creations } }` batch. The complete saved
transaction must still satisfy the current roster, anchors, absence contract and
shared quotas. Validation happens before any model call; the real verifier runs
once on the resumed candidate. This option requires the scoped strategy.

A failed resumed candidate can use the same bounded worker corrections, keeping
unaffected peer operations, then the normal joint fallback. Saved context is
explicitly labeled in correction requests. The result includes a hash-bound
`resumedInitialOperations` marker and reports only new-call costs. Callers must
retain and attribute earlier usage separately; resuming never settles an old
reservation or makes prior generation free.

Use `editFormat: 'line-range'` when existing-file workers should return inclusive
`startLine`/`endLine` ranges instead of copying exact search text. The workflow
resolves ranges against the frozen originals and returns canonical anchored
edits, so native materialization and saved-operation resumption keep the same
contract. Creations still contain whole-file text. Optional
`preserveLineBoundaries: true` completes a missing newline before untouched
source, using the original line ending. It is valid only with line-range edits.
Raw and normalized operations both retain the shared payload limit.

## Missing anchor indentation

Set `completeLineIndentation: true` with `editFormat: 'anchored'` to accept a
search string that omitted all leading spaces or tabs from its declared source
line. The complete remaining search must match exactly at that line. The resolver
prepends the original indentation to the search and to a nonempty replacement;
an empty replacement remains a deletion. It does not repair partial indentation,
line numbers, numbered-source prefixes, or changed source text.

Both gateway repair APIs report `completedLineIndentations` in admission records.
In the scoped API, this option cannot be combined with `relocateUniqueSearch`.
Normalized operations still pass the original source-digest, overlap, operation,
and payload limits before verification. The option defaults to false.
