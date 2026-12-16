# Mixed workers against a homogeneous scoped control

This prospective comparison holds the orchestration constant. Both arms use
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
| 1 | Candidate | 32/32 | 2 | 844 | 1,369 | 11,045.912 |
| 1 | Control | No public-pass selection | 3 | 29,889 | 37,402 | 26,151.961 |
| 2 | Candidate | 32/32 | 2 | 570 | 1,095 | 8,909.336 |
| 2 | Control | No public-pass selection | 3 | 15,333 | 36,862 | 26,587.456 |

Strict gate: **failed**. Candidate full-pass selections 2/2; control 0/2. Candidate faster in 2/2 pairs.

The configured localized repair ran 0 times; 0 resulting corrections passed public verification. The [repair events](../benchmarks/fusion/homogeneous-control-events.json) retain the invoked model, configured effort and admission outcome.

Neither arm invoked a localized repair in this draw. Both candidate selections
passed directly from the two Luna workers. This is evidence for inexpensive
decomposition on these tasks; it does not demonstrate a benefit from combining
different models. The all-large control admitted its proposals, fell back in
both pairs, and produced no public-pass selection. The result should not be
generalized into a model ranking.

The run used 10 model calls and 14 native checks. New estimated spend: 46,636 microUSD ($0.046636); cumulative spend/reservation: 355,604,731; remaining $44.395269. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/homogeneous-control.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
