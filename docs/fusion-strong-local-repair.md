# Strong localized repair diagnostic

A single Sol call repaired the saved distance worker failure from pair 3 of
[the fixed line-range confirmation](fusion-line-range-confirmation.md).
The repaired composition passed 27 public and 32 full top-level tests, while
its already-passing shellwords sibling stayed byte-identical. This is a
post-hoc diagnostic on one recorded failure, not a fresh policy comparison.

The input was the exact initial candidate rejected by the native compiler.
The original local Luna repair also failed compilation, and the original
whole-task fallback later failed a public shellwords test. Those calls,
charges and failed confirmation result remain unchanged.

For this probe, the model received only the failed distance source, its
original requirement, module/public-test context and the public compiler
diagnostics. Its line-range edits were applied against the failed candidate's
own source hash. Only `distance/levenshtein.go` was editable; the sibling and
all tests remained unchanged. No full-grading feedback entered the request.

The call used `openai/gpt-6.1-sol`, medium effort, a 4,096-token output cap and
no retry or fallback. It cost an additional 6,244 microUSD ($0.006244), priced
from observed usage under the pinned catalog. Four native repository checks
ran in the same restricted runtime, then compiler workspaces closed before
the success record was written. All accounting settled.

[The redacted result](../benchmarks/fusion/strong-local-repair-probe.json)
records both artifact digests, changed/unchanged paths, test counts and cost.
Original source snapshots, request and native receipts remain private.

This shows that a stronger localized repair can recover this particular
failure without replacing its successful sibling. It does not establish a
success rate, a lower total workflow cost, or a latency improvement. The
6,244 microUSD is incremental probe spend, not a replacement for the earlier
failed calls. The confirmation is not regraded. A fresh paired trial with
`workerRepairModel` set to Sol is needed to evaluate that policy; defaults
remain unchanged.
