# Shared edit-budget comparison

This fresh comparison applies the shared edit-budget fix to both arms.
Each initial worker and its localized repair may return four edits; the
whole-task fallback retains eight. This matches the combined eight-edit limit.
The preceding study remains unchanged. This comparison holds the orchestration constant. Both arms use
the published scoped workflow, the same per-file source/context, line-range
schema, compiler feedback, one localized repair, one fresh whole-task fallback,
and the same 128 KiB wire-request cap. Candidate initial workers use Luna at
low effort; control initial workers use Sol at medium effort. Both use Sol at
medium effort for localized repair and whole-task fallback. Initial request
digests are checked before dispatch; only model and effort differ.

The two-pair schedule alternates arm order. All four selections are fixed
before full grading. Both arms run the same 27 public and 32 full tests with
unchanged fixtures and cached toolchain. The fixed ceiling was 23,771,310
microUSD, 16 calls and 34 native checks. Two compiler workspaces use at most
two fresh restricted containers; no new image or dependency was downloaded.

The gate requires every candidate and control full selection to pass, lower
candidate actual and cache-neutral aggregate cost, and a faster candidate in
each pair. These are the same exposed development tasks, not an unseen cohort.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 2 | 438 | 964 | 8,183.767 |
| 1 | Control | 32/32 | 2 | 10,277 | 21,372 | 16,373.696 |
| 2 | Candidate | 32/32 | 3 | 3,879 | 7,814 | 20,568.535 |
| 2 | Control | 32/32 | 2 | 9,747 | 20,842 | 18,637.372 |

Strict gate: **failed**. Candidate full-pass selections 2/2; control 2/2. Candidate faster in 1/2 pairs.

The configured localized repair ran 1 times; 1 resulting corrections passed public verification. The [repair events](../benchmarks/fusion/edit-budget-comparison-events.json) retain the invoked model, configured effort and admission outcome.

Both candidate and control selected artifacts passed all 32 full tests in both
pairs. Candidate cost was 78.4% lower (79.2% lower without cache discounts), and
summed route time was 17.9% lower. These are descriptive results from two pairs,
not confidence bounds. Pair 2 required one Sol repair and was 1.104 times the
control route time, so the predeclared every-pair latency gate failed. The
repair's selected artifact passed full grading. This is a measured cost/latency
tradeoff, not strict latency dominance or generalization evidence.

The run used 9 model calls and 20 native checks. New estimated spend: 24,341 microUSD ($0.024341); cumulative spend/reservation: 355,629,072; remaining $44.370928. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/edit-budget-comparison.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
