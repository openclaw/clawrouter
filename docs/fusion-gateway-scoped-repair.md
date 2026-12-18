# Run a verified scoped repair

`runGatewayScopedRepair` joins the gateway transport, catalog pricing, worker accounting and existing native cascade into one caller-side operation. Each initial worker owns one editable file. The complete combined patch must pass the caller's verifier; otherwise the runner can make one fresh whole-task fallback call.

Use the [local-file CLI](fusion-scoped-repair-cli.md) to run this workflow without writing gateway transport and accounting glue.

```js
import {runGatewayScopedRepair} from '../scripts/fusion-gateway-scoped-repair.mjs';

const result = await runGatewayScopedRepair({
  transport: gateway,
  pricing, // createGatewayCatalogPricing({catalog, models})
  ledger,
  trialId: 'repair-1',
  task: {editPaths: ['convert.go', 'translate.go']},
  originals,
  expectedDigests, // SHA-256 of each original file, captured before dispatch
  contextFiles,
  instruction: 'Fix the two described regressions while preserving existing behavior.',
  workers: [
    {id: 'case-worker', path: 'convert.go', model: 'openai/gpt-6-luna'},
    {id: 'range-worker', path: 'translate.go', model: 'openai/gpt-6.1-sol'},
  ],
  fallbackModel: 'openai/gpt-6.1-sol',
  expectedTests: 31,
  verify: verifyIsolatedCompleteTask,
});
if (result.passed) useVerifiedFiles(result.files);
```

Create `gateway` with [the ordinary transport](fusion-gateway-transport.md), and `pricing` with [catalog-pinned estimates](fusion-gateway-pricing.md). `originals` and `contextFiles` are `{path, content}` arrays. They are copied before work begins. Paths must be relative and unique. Every editable file needs exactly one worker, with a unique ID and a pinned model. Source digests, import metadata, request sizes and both initial/fallback requests are checked before dispatch.

The runner builds anchored-edit prompts and structured-output schemas. Workers must copy search text after the line-number prefix verbatim, including leading tabs and spaces, and preserve replacement indentation. Workers can read the original files and supplied read-only context, but admission permits edits only to the assigned file. Empty edit arrays are allowed. Individually valid edits are combined and verified once as a whole; no worker earns acceptance merely by passing a file-local check. A combined payload exceeding the shared edit limit rejects the draft and permits the same bounded fallback.

The eight-edit batch limit is shared across initial workers. Each worker receives
an even share, with any remainder assigned in roster order; its response schema
and admission check use that limit. A localized repair keeps the same share.
The single whole-task fallback retains all eight edits. This prevents individually
valid worker batches from exceeding the combined edit count.

Each worker may set `readOnlyPaths` to select which sibling source files and supplied context files it receives. Omit the field to include all of them, or use `[]` to send only the assigned editable file. Paths must exist in `originals` or `contextFiles`, be unique, and exclude that worker's editable file; invalid selections stop before any reservation or dispatch. The selection is copied before work begins. The fresh whole-task fallback always receives every editable file and all supplied context.

A worker may also set `sourceWindows: [{startLine: 40, endLine: 75}]` to show
selected portions of its own editable file. Ranges are inclusive, use the full
original's 1-based line numbers, and must be nonempty, ordered, nonoverlapping
and in bounds. Invalid windows fail before reservation or dispatch. The prompt
keeps the full-file SHA-256 and line count and marks the visible windows; omitted
lines are not renumbered. Local repair retains that view, while the whole-task
fallback receives full source. Omit the field for the existing complete view.

Windows select prompt visibility, not an additional edit-permission boundary.
The worker still owns its original file, all edits must match the full frozen
source, and the complete resulting files still require verification. Include
needed imports, helpers and surrounding context; a smaller view can hide facts
the worker needs. This option alone establishes no quality or latency gain.

This option bounds file context; it does not filter the shared `instruction` string or model reasoning. The caller must include every dependency needed to repair a file. A smaller prompt may omit useful information, and no performance gain is promised. Full-task verification remains mandatory.

Set `editFormat: 'line-range'` to let workers return `{path, startLine, endLine, replace}` without copying original search text. Ranges are inclusive and use the frozen original's 1-based line numbers. Replacement text replaces complete lines, including their line endings: include a trailing newline when the following line must stay separate. The caller derives exact anchors from the source snapshot and checks its SHA-256, ranges, overlaps and expanded payload limits before composition. This supports replacement and deletion of existing lines; it does not insert into an empty file. The default remains `anchored`.

The same format applies to the fresh fallback. Neither format permits editing another worker's file or accepting an unverified result. Line ranges avoid source-copy errors but can still identify the wrong code or supply incorrect replacements; full-task verification remains mandatory. No performance gain is established by this option alone.

For small complete files, set `editFormat: 'full-file'`. Workers receive literal
source content and return `{"files":[{"path":"assigned.js","content":"complete source"}]}`.
Each worker must return exactly its assigned path; the fresh fallback must return
every editable path. Unchanged files must still be included. Returned content is
preserved byte for byte, including line endings and deletion to an empty file.
The runner converts each response into source-bound edits before using the same
composition, accounting and full-task verification checks.

This mode requires nonempty originals and limits original and returned content
to 16,000 JavaScript string code units per file. The existing 48,000-byte combined
edit limit also applies after conversion. It rejects source windows, anchor
recovery, line-boundary completion and Go import inspections. Use explicit whole
files when their complete contents fit these limits; retain anchored or line-range
edits for larger files and partial source views. This option avoids copied anchor
errors but does not establish a model-quality improvement.

With line ranges, set `preserveLineBoundaries: true` when replacements must remain separate from the immediately following untouched original line. If a nonempty replacement before that line omits its trailing newline, the caller completes it using the replaced line's LF or CRLF ending. It leaves deletion, already terminated replacements, end-of-file replacements and joins between adjacent edited ranges unchanged. Completed endings still count toward all edit-size limits, and admission summaries report `completedLineEndings`. This is opt-in because callers may intentionally join lines; the default preserves replacement bytes exactly. It does not repair indentation or other syntax, and the resulting files still require full verification.

`verify(files, {phase, signal})` owns isolated execution and must return `{valid: true, passed: boolean, assertions: expectedTests}`. Optional `skipped`, `cancelled` and `todo` counts must be zero. Incomplete or invalid receipts and verifier exceptions stop the run; they do not authorize another model call. The callback must honor cancellation and clean up its own execution resources. The runner never executes generated code itself.

For a conclusively classified compiler rejection, the verifier may instead return `{kind: 'compile-failed', valid: true, passed: false, assertions: 0}`. Here `valid` attests the compiler outcome, not test execution. This rejects the artifact and permits the existing single fallback; it never accepts files or claims that tests ran. The caller must distinguish source compilation errors from interrupted execution, infrastructure failures and unknown outcomes, which still stop the run. A compiler rejection of the fallback ends the run without another call.

Initial parse/admission failures or a complete failed test run allow one fallback. Its prompt contains the original whole task and context, without failed worker answers or diagnostics. Refusal/safety stops, unknown accounting, invalid verification and cancellation stop dependent calls. Accounting is drained before returning from an aborted cascade.

Set `repairWorkerOnCompileFailure: true` to permit one localized worker repair before that fallback. After both initial batches admit, the caller's verifier may return a conclusive compiler rejection with a source-bound hint:

```js
return {
  kind: 'compile-failed', valid: true, passed: false, assertions: 0,
  workerRepair: {path: 'convert.go', feedback: 'convert.go:58: unexpected closing brace'},
};
```

The caller must establish the failing file from its verified compiler result; model responses do not supply this hint. Its path must match one worker, and feedback must be nonempty and at most 12,000 UTF-8 bytes. Invalid hints stop the run. An absent hint takes the ordinary fresh fallback path.

For a confirmed Go compiler rejection, `goTypeMismatchRepairHint` from
`scripts/fusion-go-failure-feedback.mjs` can produce this two-field hint from
`{files, editPaths, diagnostics}`. Pass the exact current candidate files and
compiler output. It accepts up to eight located assignment type mismatches or `invalid argument:
mismatched types … (previous argument) and …` diagnostics in one declared
editable Go source. These two type-error forms may appear together. It rejects mixed
error classes, test files, other paths and out-of-range byte locations; `null`
keeps the existing fallback path. It does not attest a compiler exit, edit
source, invoke a model or accept a repair. The caller still establishes the
compiler failure and recompiles/tests the repaired candidate. The syntax-only
classifier retains its existing meaning.

Set `repairWorkerOnTestFailure: true` to also permit a localized repair after a complete failed test run. Return the same `workerRepair: {path, feedback}` hint with `{valid: true, passed: false, assertions: expectedTests}`. The caller must attribute the failure to that worker and supply only public test feedback; deferred evaluation results must not influence the repair. Passing, incomplete, skipped or invalid test receipts cannot authorize a repair. The compiler and test options are independent and both default to `false`.

Set `maxWorkerRepairs: 2` to allow two independent failures to be repaired in
one parallel round. The default remains `1`; the limit must be an integer from
1 through 8. A verifier may return `workerRepairs: [{path, feedback}, ...]`
instead of `workerRepair`. Paths must be distinct assigned files, and the
combined feedback must fit 12,000 bytes. The caller must establish each failure
from its verifier; model output cannot provide these hints.

The group uses each worker's own original source, previous response and edit
quota. All repair reservations are persisted before any repair is dispatched.
Unaffected siblings keep their edits. Admission repair can also group complete
rejected responses up to this limit. There is still only one repair round and
one fresh fallback; enabling a larger group does not add recursive retries.
Budget for the whole repair group. In CLI configuration, set this limit under
`options.maxWorkerRepairs`.

Set `workerRepairSource: 'candidate'` to build compiler/test repair prompts from
the rejected combined candidate. Line numbers, anchors and source digests then
refer to that candidate, matching the verifier's diagnostic locations. The
repair sees its full assigned file by default, even if its initial request used
source windows; `readOnlyPaths` still selects the visible context, using current
candidate siblings. It receives fresh candidate context instead of the prior
original-coordinate edit response. The default is `'original'`.

For candidate-source repairs, the verifier may return
`workerRepair: {path, feedback, sourceWindows: [{startLine, endLine}]}` to show
only the relevant portions of that verified candidate. Batch `workerRepairs`
accepts the same field per path. Windows use inclusive, one-based candidate
line numbers, must be ordered and non-overlapping, and are limited to 32 ranges
per hint. The runner validates and snapshots them before another model call.
Return fresh windows for each repair round when earlier edits move lines.
Omitting the field preserves full-file context; original-source repair rejects
window hints because their coordinates would be ambiguous. File ownership,
exact-source edit admission, budgets and complete-candidate verification keep
their existing rules.

Each returned patch is checked against that candidate, then converted back to
an original-coordinate edit before composition. Passing siblings keep their
edits. The conversion uses one changed span; if it exceeds the existing anchor
text or shared payload limit, the local repair is rejected and the existing
fallback remains available. Admission failures without a combined candidate
still use original-source repair. CLI users set `options.workerRepairSource`.

The repair calls the same worker model by default. Set `workerRepairModel` to a model in `pricing.pins` to use a different model for that one localized repair, such as a stronger model after a small worker fails. This selection does not enable repair by itself: the compiler or test option and a valid verifier hint are still required. The model and its request shape are checked before initial workers dispatch; the actual repair is quoted and reserved with its feedback before dispatch.

By default the repair preserves the original worker's effort, even when `workerRepairModel` selects a different model. Set `workerRepairReasoningEffort` independently to use `none`, `minimal`, `low`, `medium`, `high` or `xhigh` for that localized request. For example, low-effort workers can use a pinned stronger repair model at medium effort. The selected route must support the effort. The override is validated and its request shape is priced before the initial workers dispatch; the actual feedback-bearing repair is still quoted and reserved before it runs. Neither override enables repair by itself, and the whole-task fallback keeps its existing effort.

By default, the repair preserves the original worker's schema, source and context, its own previous response, and the public feedback. It returns a replacement edit batch against the frozen original coordinates. Successful sibling batches are retained. The complete combined result must pass verification again; an invalid or failing repair permits the existing single fresh whole-task fallback. There is at most one localized repair total, even with both failure options enabled. The verifier receives the additional `worker-repair` phase when either option is enabled.

This permits at most two calls beyond the initial worker group: one localized repair and one fresh fallback. Both groups are reserved before dispatch and fully accounted. Attempts/admissions/verifications expose the repair phase; the outer draft step's cost includes it. Defaults remain unchanged, and no cost or latency gain is promised.

A recorded-output replay exercised the test-failure path against two Go repository tasks. The initial combined patch completed 122 tests and failed the strengthened ordered-map contract. Replacing only that worker's edits with a previously recorded passing answer preserved the sibling bytes and passed all 122 public and full-grading tests. The replay used three mock requests, six native checks and zero new model calls. It establishes routing and verification behavior, not fresh repair quality or performance.

Defaults are 8,192 maximum completion tokens, medium reasoning and a five-minute workflow deadline. Individual workers can set `reasoningEffort`; `reasoningEffort` also sets the fallback default. Set `relocateUniqueSearch: true` only when unique exact-search relocation is appropriate. Optional `goImportInspections` enables the existing source-bound Go import blank-line recovery; it requires qualified parser declarations and matching source digests. It does not permit arbitrary fuzzy edits.

The result contains `passed`, accepted `files` (otherwise `null`), total estimated `costMicros`, `costBasis`, stage steps, worker attempts, admission summaries, complete verification summaries and pricing pins.

Rejected admission summaries include a `reason` code. Response failures use
`response_truncated`, `response_paused`, `response_empty`,
`response_context_limit`, `response_unknown_stop`, `response_invalid_schema`,
`response_unknown_content`, or `response_incomplete` for an unrecognized
non-complete disposition. Invalid JSON, envelope shape and batch count use
`invalid_json`, `invalid_edit_payload` and `too_many_edits`.

Edit validation exposes only allow-listed validator codes, such as
`source_anchor_mismatch`, `source_anchor_not_unique`, `invalid_line_range`,
`overlapping_anchored_edits` and `edit_payload_too_large`. Other recognized
validation failures fall back to `invalid_edits`; failed import recovery uses
`import_recovery_failed`. Successful admissions have no `reason` field.
These codes contain no provider text, search/replacement content or raw error
diagnostics. They explain rejection; they do not authorize another retry or
change the existing repair and fallback limits.
 Prompts, raw responses and verifier output are not logged by the runner. The stage label `scoped-workers` names the coordinator step; actual called models are recorded per worker.

This remains opt-in caller-side repair. It changes no Worker route, deployment or Fusion default. Mocked tests and replayed outputs establish integration behavior; fresh gateway calls and isolated runtime qualification are still needed before claiming a production gain.

Set `repairWorkerOnAdmissionFailure: true` to permit the same single localized
repair when exactly one worker returns a complete response that fails edit
admission. Every sibling must have an admitted batch. The runner supplies a
bounded rejection reason and asks for corrected anchors against the frozen
original. Truncated, incomplete and refused responses do not qualify. The
repair preserves the worker's source windows and read-only context, and uses
`workerRepairModel` when configured. Admission, compiler and test repair share
one attempt; a failed repair goes to the existing fresh fallback. Successful
admission still requires whole-task verification. The option is off by default.

Set `verifyCompletedWorkersOnTruncation: true` to try admitted worker edits when
every missing worker stopped at its output-token limit. Files assigned to those
truncated workers retain their original bytes. At least one admitted edit must
change source, and the complete task still has to pass the configured verifier.
This check adds no model call. Both completed and truncated calls remain charged;
admission records retain the truncation and verification records list
`omittedWorkerIds`. Other invalid or incomplete responses do not qualify.
The option is off by default. If verification fails, existing repair and fallback
settings continue to apply.

## Separate compiler verification

Set `requireCompilerVerification: true` in the scoped or file-repair runner when
runtime tests do not also prove compilation. The native cascade accepts the same
option. TypeScript executed through type stripping needs this distinction:
passing Node tests does not establish that `tsc --noEmit` passes.

In this mode, every complete runtime verdict must also include a boolean
`compilerPassed`. A successful verdict requires `compilerPassed: true`.
Missing, malformed or contradictory evidence stops the run without buying a
fallback. A conclusive compiler rejection can use the existing
`{kind: 'compile-failed', valid: true, passed: false, assertions: 0}` form;
`compilerPassed: false` is then retained in the normalized result. Configured
compiler-guided repairs and their accounting continue to work.

The verifier still owns compiler execution. Run the pinned project compiler
against the exact candidate and retain its command/version, candidate digest,
exit status and output receipt. This option enforces the verifier contract; it
cannot prove that a plugin's assertion is truthful. Existing combined native
compile-and-test verifiers, such as Go test suites, retain the default behavior.

### Combining indentation completion and relocation

For anchored edits, `completeLineIndentation: true` can be combined with
`relocateUniqueSearch: true`. A batch can then contain an edit missing only its
leading indentation at the supplied line and a separate exact search with an
incorrect line number. Validation still uses the same original source digests,
checks the final normalized payload limits and rejects overlapping edits.

Relocation requires one exact, line-boundary match in the declared file. It does
not guess a new location for a search that also omits indentation. Ambiguous
searches remain rejected. Both options default to false; neither changes the
compiler or test gate. Scoped CLI configurations accept both boolean options
under `options`.

`completePartialLineIndentation: true` additionally accepts a search missing
only a prefix of the first line's indentation. For example, a search beginning
with two spaces can match a declared source line beginning with four spaces
only when prepending the other two spaces makes the complete search exact.
The same missing prefix is prepended to a nonempty replacement; an empty
replacement remains a deletion. Other lines and internal whitespace are never
changed. Source digests, payload limits and overlap checks still apply.

This option is boolean, defaults to false, and requires anchored edits. It also
handles completely omitted indentation without enabling `completeLineIndentation`.
The existing `completeLineIndentation` option continues to reject partial
indentation. Direct callers of `completeAnchoredIndentation` can select the same
behavior with `allowPartialIndentation: true`.

### Recovering copied search labels

`runGatewayScopedRepair({recoverSearchLabels: true, ...})` can recover an
anchored search that copied the displayed `N|` line labels. Every label must
start at the edit's declared line number and increase consecutively, and the
stripped text must match that exact position in the frozen source. Literal
source text that already matches is preserved. Replacement bytes are unchanged.

A single separator space after each copied label can also be removed when
that is necessary for an exact match. Label-only removal is tried first, so
real source indentation is preserved. This does not trim arbitrary whitespace
or search for another source location.

This library option defaults to `false`. It runs before optional indentation
completion and records the number of recovered searches in each admission's
`recoveredSearchLabels` field. Incorrect numbers, missing lines and changed
source whitespace remain subject to normal rejection. Source digests, raw
payload limits, overlap checks and full candidate verification still apply.

Anchored workers receive an explicit instruction to return literal source in
both `search` and `replace`, without displayed line-number prefixes. This
instruction does not rewrite replacement bytes or relax native verification.

Callers handling edits directly can use `recoverAnchoredSearchLabels` from
`fusion-anchored-edits.mjs`. It returns copied edits and recovered indices;
call `applyAnchoredEdits` afterwards to validate and apply the complete batch.

## Initial-only handoff

`runGatewayScopedRepair({initialOnly: true, ...})` runs the initial worker phase
and any configured worker repairs without calling the direct fallback. Defaults
remain unchanged. A failed result includes `failedCandidate: {files, verification}`
only when a candidate was admitted and received conclusive failing verification.
Its normal `files` field stays null; the failed candidate is input for another
repair step, not accepted output. Unadmitted responses and incomplete verification
do not produce this handoff. The CLI uses it for `mentor.when: "failed"`.

Scoped cascade steps preserve the current complete candidate’s compiler verdict
when runtime checks fail. A test rejection still returns `passed:false` and
`files:null`; it does not turn a compiled candidate into a compilation failure.
A later incomplete repair batch cannot reuse an earlier compiler verdict.

For a measured use of saved-candidate compiler recovery, see the
[compiler-recovery study](fusion/compiler-recovery.md). It includes the failed
cheap attempt in cost totals and states the limits of its single-case result.

For a saved response recovered after a copied display separator, see the
[CLI draft-recovery study](fusion/cli-draft-recovery.md). It distinguishes the
failed initial comparison from the later fully tested recovery.
