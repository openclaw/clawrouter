# Prospective mixed type-feedback comparison

This fresh two-pair study uses the published mixed Go argument/assignment
type-feedback helper. Initial Luna-low requests, Sol-medium control and
localized repair, source/context, fixtures, 27 public tests and 32 full tests
match the preceding stronger-repair study. Only diagnostic eligibility changes.

Both arms retain the enforced 128 KiB wire-request cap. The candidate allows
one localized repair and one fresh whole-task fallback; the control allows
one fresh whole-task retry without localized repair or diagnostic feedback. The frozen ceiling is 14,178,930 microUSD,
12 model calls and 30 native checks, with two compiler workspaces and at most
two fresh restricted containers. No new images or dependencies were downloaded.

All four selections are fixed before full grading. The strict gate requires
both arms to pass every full suite, lower candidate actual and cache-neutral
cost, and a faster candidate in both pairs. Earlier failures remain unchanged.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 2 | 481 | 1,007 | 10,383.661 |
| 1 | Control | No public-pass selection | 2 | 13,252 | 34,120 | 29,116.751 |
| 2 | Candidate | 32/32 | 3 | 8,559 | 7,968 | 20,310.582 |
| 2 | Control | No public-pass selection | 2 | 14,362 | 35,230 | 31,618.841 |

Strict gate: **failed**. Candidate full-pass selections 2/2; control 0/2. Candidate faster in 2/2 pairs.

The configured localized repair ran once and passed public verification. Its selected artifact also passed all 32 full tests. The [repair events](../benchmarks/fusion/mixed-type-comparison-events.json) retain the invoked model, configured effort and admission outcome.

Both whole-task control attempts in pair 1 failed compilation. Initial output
contained an undefined identifier; the fresh fallback introduced invalid syntax.
These are observed output failures, not output-token-limit failures. The control
retries the original request without compiler feedback; this comparison does not
isolate model choice from decomposition and repair behavior. A homogeneous
all-large-model run through the same scoped workflow is the stronger next control.

The run used 9 model calls and 20 native checks. New estimated spend: 36,654 microUSD ($0.036654); cumulative spend/reservation: 355,558,095; remaining $44.441905. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/mixed-type-comparison.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
