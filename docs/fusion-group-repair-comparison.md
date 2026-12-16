# Prospective grouped-repair comparison

This fixed three-pair study uses the [published grouped-repair API](https://github.com/openclaw/clawrouter/pull/1857).
Both arms allow one parallel round containing at most two localized repairs,
followed by at most one fresh whole-task fallback. Candidate initial workers
use Luna-medium; control initial workers use Sol-medium. Both use Sol-medium
for repairs and fallback, with the same source, context and per-worker edit limits.

The verifier issues a repair group only if every failed repository has a
source-bound compiler location in an assigned file. Unknown or partially
localized failures produce no group. A zero-model replay first recovered both
hints from a prior two-file compiler rejection. No saved candidate was injected
into this prospective run, and initial request bodies match the preceding study.

Both arms enforce a 64 KiB wire-request cap, reduced equally from 128 KiB to
bound the larger possible repair group. All fixed initial bodies fit unchanged.
Feedback-bearing requests must fit too. The ceilings were 38,053,137 microUSD,
30 model calls and 50 native checks. The cached image and at most two fresh
restricted compiler containers were reused; no images or dependencies were downloaded.

All six selections were fixed before full grading. The unchanged cost-first
profile requires both arms to pass every full suite, at least 50% savings in
both cost measures, no aggregate slowdown and no candidate pair above 1.25
times its control latency. The original every-pair-faster gate remains separate.
These two exposed development tasks do not establish generalization.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | No public-pass selection | 4 | 46,750 | 61,078 | 80,614.077 |
| 1 | Control | No public-pass selection | 4 | 20,640 | 45,392 | 37,075.008 |
| 2 | Candidate | 32/32 | 2 | 738 | 1,264 | 8,568.265 |
| 2 | Control | 32/32 | 2 | 9,957 | 21,052 | 13,960.317 |
| 3 | Candidate | 32/32 | 2 | 419 | 945 | 5,326.059 |
| 3 | Control | 32/32 | 2 | 10,217 | 21,312 | 14,884.399 |

Strict gate: **failed**. Candidate full-pass selections 2/3; control 2/3. Candidate faster in 2/3 pairs.

Cost-first profile: **failed**. [The frozen decision record](../benchmarks/fusion/group-repair-comparison-decision.json) preserves its limits and the separate strict result.

Localized repair used 2 model calls across 2 repair rounds; 0 rounds passed public verification. The [repair events](../benchmarks/fusion/group-repair-comparison-events.json) retain each worker identifier, model and outcome.

Both arms passed two of three full suites. Neither gate qualified. The first
candidate exhausted a failed localized repair and a truncated fallback;
the first control also failed after repair and fallback. Candidate actual cost
and aggregate latency exceeded the control. No multi-worker repair group ran:
both invoked rounds contained one repair. The zero-model two-hint replay proves
localization behavior, but this live draw does not qualify parallel repair quality.

The run used 16 model calls and 28 native checks. New estimated spend: 88,721 microUSD ($0.088721); cumulative spend/reservation: 355,842,469; remaining $44.157531. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/group-repair-comparison.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
