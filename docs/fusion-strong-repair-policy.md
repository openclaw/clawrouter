# Prospective stronger local repair

This two-pair study uses the published independent repair-effort control. The
initial Luna workers remain at low effort. A single localized correction, if
needed, uses Sol at medium effort. The control and whole-task fallback still
use Sol at medium effort. The original requests, source/context, fixtures,
27 public tests and 32 full tests match the preceding line-range studies.

Both arms enforce a 128 KiB wire-request cap so the stronger repair reservation
fits the campaign budget. Their fixed initial/control payloads fit unchanged.
Any feedback-bearing repair must also fit that cap; oversized requests cannot
silently exceed the reservation. The frozen ceiling was 14,178,930 microUSD,
12 model calls and 30 native checks, using the same two compiler workspaces and
fresh restricted containers. No new image, dependency or source was downloaded.

This is a new prospective draw. It does not replay the previously rescued
failure or overwrite the failed four-pair confirmation. All four selections
are fixed before full grading. The strict gate still requires both arms to
pass every full suite, lower candidate actual and cache-neutral cost, and a
faster candidate in both pairs.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | No public-pass selection | 3 | 7,526 | 18,486 | 20,165.299 |
| 1 | Control | 32/32 | 2 | 15,962 | 36,830 | 31,268.149 |
| 2 | Candidate | 32/32 | 3 | 10,719 | 10,205 | 18,874.914 |
| 2 | Control | No public-pass selection | 2 | 15,812 | 36,680 | 29,611.947 |

Strict gate: **failed**. Candidate full-pass selections 1/2; control 1/2. Candidate faster in 2/2 pairs.

The configured localized repair ran 1 times; 1 resulting corrections passed public verification. The [repair events](../benchmarks/fusion/strong-repair-policy-events.json) retain the invoked model, configured effort and admission outcome.

Pair 1 produced mixed Go argument-type and assignment-type errors. The frozen
feedback helper rejected that group, so no local repair ran; its whole-task
fallback also failed public verification. Pair 2 invoked the configured Sol
repair and its selected artifact passed all 32 full tests. This demonstrates
one successful repair, not a reliability improvement across the study. The
subsequent mixed-diagnostic helper fix is excluded from this frozen run.

The run used 10 model calls and 22 native checks. New estimated spend: 50,019 microUSD ($0.050019); cumulative spend/reservation: 355,521,441; remaining $44.478559. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/strong-repair-policy.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
