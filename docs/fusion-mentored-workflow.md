# Opt-in mentor workflow

`runMentoredWorkflow` in `scripts/fusion-verified-workflow.mjs` reviews an
existing candidate with a mentor, then asks a worker to implement supported
findings. By default it makes at most three model calls: review, revision, and one repair
if the revision fails public checks. It does not change router defaults or
make network calls itself.

```js
import { runMentoredWorkflow } from './scripts/fusion-verified-workflow.mjs';

const result = await runMentoredWorkflow({
  models: { mentor: mentorModel, worker: smallModel },
  artifact: candidate,
  initialCostMicros: candidateCostMicros,
  invoke: modelAdapter,
  verify: publicVerifier,
  signal,
});
```

The adapter receives `{ stage, model, artifact, feedback, findings, signal }`.
Stages are `mentor-review`, `worker-revision`, and `worker-repair`. Review
receives `findings: null`; worker calls receive the mentor findings and the
latest candidate's public verification result.

- Review returns `{ findings, costMicros }`. Validate the provider's schema and
  ground each finding in the current candidate before returning at most four
  structured-cloneable findings. Treat them as untrusted suggestions. Return
  `null` for an unusable review; `[]` means a valid review found no defects.
- Worker calls return `{ artifact, costMicros }`. A null artifact is an explicit
  unusable revision. Failed and null revisions remain selected; the helper does
  not hide them by restoring the original candidate.
- `verify` receives `{ artifact, stage, model, signal }` and returns booleans
  `compilerPassed` and `runtimePassed`, plus optional cloneable feedback. It
  checks the initial candidate (`stage: 'initial', model: null`) and every
  non-null revision. Use only public checks here. Hidden evaluation results
  must not influence selection or repair. Optional `advisoryPassed` does not
  request another repair in this workflow.
- `onStep` receives content-free metadata after each model call. Raw artifacts,
  findings and feedback are excluded. Store sensitive evidence separately.

The result contains `artifact`, `verification`, `publicPassed`, `reviewStatus`,
`steps`, `costMicros`, and `elapsedMs`. `reviewStatus` distinguishes `not-run`,
`rejected`, `empty`, and `findings`. A public pass is not proof of correctness
or a valid mentor review. Null initial artifacts stop without model calls.

`initialCostMicros` accounts for the full existing candidate attempt chain;
it is not charged again. Each adapter response reports its actual nonnegative
integer cost in microUSD. The caller must reserve a conservative budget before
each dispatch and retain provider accounting if a call errors or is aborted:
the helper throws in those cases and does not produce a settlement receipt.

`maxRepairAttempts: 0` disables the final repair; the default is `1`.
`repairRejectedArtifact: true` separately permits one extra worker call after
an explicitly rejected artifact. It defaults to `false`. The adapter must return
`{ artifact: null, rejection: { kind: 'artifact-validation', feedback }, costMicros }`.
Use this only for a concrete artifact validation failure, such as an ambiguous
edit anchor. Provider errors and refusals are not artifact validation failures.
An unclassified null result does not request recovery.

This opt-in adds the `worker-admission-repair` stage and raises the maximum to
four model calls. The callback receives the source artifact used by the rejected
attempt and a verification receipt whose `feedback` contains `rejected`,
`diagnostics`, and `previousVerification`. That artifact is input context only: the new response
becomes the result, even when it is null or fails verification. There is no
second admission retry. Include the extra call in the caller's budget reserve.

`deadlineMs` defaults to 900000 and cannot exceed 1800000. Callbacks must honor
the supplied signal and cancel their provider work. The helper stops waiting
on cancellation even when a callback ignores it; this cannot cancel an upstream
request by itself. Errors never authorize retries or a model fallback.

The [mentor study](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/fusion-mentor-worker-study.md) measured a strong mentor with
a small worker on three exposed tasks. It supports testing this opt-in path,
not enabling it globally or claiming equivalent quality on unseen tasks.

An offline replay of the nine workflows in that study matched their recorded
provider request bodies, decoded findings, selected artifacts, public results,
and total costs. It used the existing receipts and made no model calls. This
checks extraction fidelity; it is not a new quality measurement.

## Reviewing a failed candidate through the gateway

The programmatic `runGatewayMentoredRepair` adapter can review a conclusively
failed candidate when `reviewFailedCandidate: true` is set. Its default still
requires a passing initial compiler/test recheck. The scoped file CLI continues
to review successful repairs only.

With this opt-in, the mentor receives the validated compiler/runtime verdict and
the verifier's bounded feedback alongside the candidate windows. Incomplete
verification still stops before a model call. A compile failure must use the
explicit `compile-failed` receipt; it is not inferred from missing test results.

Empty or rejected findings leave the failed candidate failed and skip the
revision worker. Nonempty, source-grounded findings can authorize the existing
bounded revision workflow. Every revision must pass the complete compiler/test
gates. Provider errors, unknown charges, context caps and cancellation retain
their existing stop behavior; the flag does not authorize a fallback or retry.

## Smaller revision context

Set `revisionContextLines` to an integer from 0 to 20 in
`runGatewayMentoredRepair`, or in the scoped CLI's `mentor` object, to show the
revision worker only grounded findings and that many surrounding lines.
Omission or `null` preserves full-file revision context. This is an experimental
cost control; it has no measured quality improvement yet.

The adapter merges overlapping windows, omits files without findings, and uses
the existing numbered-source projection with complete file hashes and absolute
line numbers. Each replaced span must fit entirely inside one displayed window.
It applies accepted edits to the complete candidate and runs the usual full
compiler/test verification. A window does not limit the verifier's coverage.

The complete revision request, including transformed wire overhead, must fit
`maxContextBytes` before reservation. Oversized context stops without a worker
call. The result's `revisionContext` records windows and request sizes. If a
failed revision changed the quoted lines, the original findings are stale and
cannot authorize a further paid repair. Unique-search relocation is incompatible
with this mode; use the displayed absolute coordinates. Other defaults and
provider-error behavior are unchanged.

Set `maxRevisionContextBytes` (512–262144) to bound the complete revision request
independently of the critic's `maxContextBytes`. For example, a 32768-byte critic
can diagnose a full candidate while an 8192-byte revision cap keeps the small
worker request bounded. Both request and transformed wire sizes must fit before
reservation. This also works for full-file revisions. Omission or `null` retains
the existing behavior: windowed revisions inherit the critic cap and full-file
revisions have no additional local cap.

## Complete-file revisions

Use `editFormat: 'full-file'` in `runGatewayMentoredRepair`, or
`mentor.editFormat` in the scoped CLI, to return complete corrected files instead
of line-range or search-based edits. The worker receives literal source only for
files named by grounded findings, with each current file's hash. Its response
must contain every requested file exactly once, with at most 64 KiB per file.
Other candidate files are preserved and the complete candidate is verified.

This mode does not accept `revisionContextLines` or line-edit mechanics. The CLI
keeps those mechanics for its initial workers and disables them for complete-file
revisions. The complete revision request, including transformed wire overhead,
is bounded by `maxRevisionContextBytes`, or `maxContextBytes` when omitted. A
failed revision cannot reuse a finding whose exact source quote has changed.
Defaults remain search-based edits.

One known-case diagnostic using a complete-file response passed compiler,
original, public and official checks after a line-range candidate failed. It is
not a fresh comparison or evidence of a general quality gain. This mode remains
opt-in for further evaluation.

## Separate critic output budget

Set `maxMentorCompletionTokens` (1–32768) to limit the critic's output separately
from the revision worker. For example, use 1024 for short grounded findings while
keeping `maxCompletionTokens: 8192` for a complete-file revision. The scoped CLI
accepts the same setting under `mentor`. Omission or `null` keeps the shared
`maxCompletionTokens` limit. Both requests still receive their own budget quote
before dispatch; this option does not change request-byte or spending limits.


## Retaining a verified result after a credit rejection

`runGatewayMentoredRepair` accepts `retainVerifiedOnCreditError: true`. It keeps
an already verified candidate when the reviewer's first call receives HTTP 400
with a classified `invalid_request_error` for insufficient credit. This option
is disabled by default. It does not recover failed initial verification, worker
revision failures, cancellation, or other provider errors, and it sends no retry.

The returned `reviewStatus` is `unavailable`, with reason
`reviewer-insufficient-credit`. The original candidate passed its compiler and
complete test checks; the reviewer did not approve it. The full uncertain
reservation stays in the blocked ledger. `costMicros` includes that reservation,
`unknownCostMicros` identifies it, and `budgetBlocked` is `true`. Reconcile the
failed request before reusing that ledger; this option does not release money or
permit another call on it.

## Recovering an incorrect reviewer line hint

Set `relocateUniqueFindingQuotes: true` on `runGatewayMentoredRepair`, or under
`mentor` in the scoped CLI. When a finding's declared line does not match its
quote, the adapter can locate that exact quote in the current candidate instead.
The complete quote must match whole source lines, occur exactly once in the
entire file, and remain entirely within the context already shown to the critic.
No text is approximated or read-only context promoted into edit authority.

Defaults stay strict. Ambiguous, changed, partial-line and out-of-window quotes
remain rejected. Normal findings at their declared lines keep existing behavior.
The revision receives the corrected line and unchanged quote; the review
admission records `relocatedQuotes`. This recovery applies only to the initial
critic response. It does not relocate stale findings after a worker changes the
candidate, alter spending limits, or skip full verification.

### Rejected finding diagnostics

A rejected review keeps `reason: "ungrounded_findings"` and adds `findingError`
to its admission. `findingError.code` identifies an invalid review or finding
shape, invalid line range, unreviewed path, empty quote, invisible range,
nonmatching quote, or duplicate range. `findingError.findingIndex` is the
zero-based index of the first rejected finding; malformed review envelopes have
no index. The diagnostic contains no path, source quote, or reviewer prose.

The whole review remains rejected if any finding fails. No revision or retry is
dispatched by this diagnostic, and the reviewer call remains accounted. A
previously verified candidate stays available; a failed candidate stays failed.

Review and revision caps can be explicitly raised to 262144 bytes for complete
candidates that exceed 128 KiB after numbering and request serialization. The
default review cap remains 32768 bytes. The transport must allow the resulting
wire request too; each request is still checked and reserved before dispatch.
