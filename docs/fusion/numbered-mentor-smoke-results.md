# Derive review ranges from exact quotes

In the numbered-window smoke, the mentor cited the correct start line, but the
response still contradicted itself: a seven-line
quote was assigned a six-line range. Strict admission rejected it. No worker
ran and the candidate remained unchanged, so this is another negative
development result, not a quality gain.

The [report](../../benchmarks/fusion/numbered-mentor-smoke-report.json) preserves
the result separately from the [unnumbered smoke](bounded-mentor-smoke-results.md).
The engineering response removes the redundant `endLine` from model output.
The caller can calculate it directly from the exact quote.

## What the single follow-up tested

The run used the numbered-window adapter at
`842373b21e03f564b30ee6d4ffe599c66e6d277c`, the same fixed Go timeout candidate,
`openai/gpt-6-luna`, and a 2,048-token completion limit. The policy permitted one
review and at most one revision, with no repair retry. Its maximum quote was
$0.089088 within a $0.25 trial cap.

The source, compiler qualification, 14 public checks, 24 original checks and two
diagnostic identities were reused by hash. They were not rerun simply because
the prompt format changed. The diagnostics and earlier review output were excluded from model context.
The original task instruction and the same candidate windows were supplied
as before.

This is a known development case. It is not a fresh held-out sample, and one
stochastic response per format cannot establish a causal effect of numbering.

| Observation | Unnumbered smoke | Numbered smoke |
| --- | ---: | ---: |
| Model calls | 1 | 1 |
| Revision calls | 0 | 0 |
| Estimated incremental model cost | $0.000770 | $0.000840 |
| Cache-neutral estimate | $0.000664 | $0.000711 |
| Review admission | Rejected | Rejected |
| Unchanged candidate's diagnostics | 1/2 | 1/2 |

The numbered response identified `rest/engine.go:292` correctly. Its exact quote
covered lines 292–298, but `endLine` was 297. The run retained that rejection and
did not reinterpret the response or issue another model call. The finding's
semantic correctness was not established at admission. A separate source
review found that the finding conflated shared transport deadlines with
per-route timeout middleware: ordinary routes retained their configured
middleware timeout. The actual positive-override defect occurs on a different
path, where no route disables timeouts and a shorter global connection deadline
clips a longer route timeout. The finding did not identify that path.

This source assessment is separate from the frozen model result. Correct
coordinates alone would not have made this finding a useful repair instruction.

Both smoke runs together added $0.001610 in model estimates. They share a seed
whose earlier selected path cost $0.012458; that history is not charged twice.
All new calls settled with no unknown charge. The campaign had $38.696495
remaining. These are client usage estimates, not invoices, and exclude local
execution, orchestration and source review. The numbered run created no native
container because it returned the unchanged, already-qualified candidate.

## Caller-side range derivation

The provider schema now requests only `path`, `startLine`, `quote` and `reason`.
For a quote containing seven lines, the caller derives
`endLine = startLine + 7 - 1`. It still requires every quoted byte to match the
candidate at that exact start line and the whole span to fit within the visible
window. It does not trim whitespace, relocate a quote, or accept a model-supplied
extra end-line field. Verified findings receive the derived end line before
being sent to a revision worker.

Offline tests cover multiline quotes, shifted or overflowing starts, a quote
past the file end, extra fields, and exact quotes outside the displayed window.
This change has not yet demonstrated a live repair gain.

## Reproduction and retained evidence

The candidate is identical to the previous smoke. Its
[seed patch](../../benchmarks/fusion/mentor-smoke-seed.patch) and
[reproduction instructions](bounded-mentor-smoke-results.md#reproduce-the-candidate-behavior)
remain applicable. No model response or diagnostic result was overwritten.
The report includes hashes for the frozen inputs, response, ledger and sealed
selection. Raw model receipts remain private, so those hashes do not
independently reproduce billing. Default routing and deployment are unchanged.
