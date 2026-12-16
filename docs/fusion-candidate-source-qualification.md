# Candidate-state API qualification

This fresh three-pair study uses the [published candidate-state repair API](https://github.com/openclaw/clawrouter/pull/1862)
on both arms. Initial candidate workers use Luna-medium; control workers use
Sol-medium. Both use Sol-medium for repairs and fallback. Initial and fallback
requests retain original-source coordinates; only localized repairs use the
verified failed candidate as their source and coordinate base.

The caller must localize every failed repository before issuing a group of at
most two repairs. Each repair retains its file quota and selected context; the
API validates it against the candidate, then rebases the result for composition.
Passing siblings retain their edits. There is one repair round and one fresh
whole-task fallback. Initial requests, task inputs and verification fixtures
match the preceding grouped-repair study.

The fixed ceilings were 38,053,137 microUSD, 30 model calls and 50 native checks,
with a 64 KiB request cap. The existing cached image and at most two fresh
restricted compiler containers were reused. No images or dependencies were
downloaded. All six selections were fixed before full grading.

The unchanged cost-first profile requires both arms to pass every full suite,
at least 50% savings in both cost measures, no aggregate slowdown and no
candidate pair above 1.25 times its control latency. The stricter every-pair-
faster gate is separate. These two exposed development tasks do not establish
generalization, and fresh draws do not isolate a causal before/after effect.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 3 | 12,315 | 10,820 | 16,021.464 |
| 1 | Control | No public-pass selection | 3 | 13,883 | 35,412 | 23,883.582 |
| 2 | Candidate | 32/32 | 2 | 696 | 1,221 | 9,158.176 |
| 2 | Control | 32/32 | 3 | 17,433 | 38,962 | 33,086.302 |
| 3 | Candidate | 32/32 | 3 | 5,887 | 5,421 | 12,447.139 |
| 3 | Control | 32/32 | 2 | 10,237 | 21,332 | 17,053.816 |

Strict gate: **failed**. Candidate full-pass selections 3/3; control 2/3. Candidate faster in 3/3 pairs.

Cost-first profile: **failed**. [The frozen decision record](../benchmarks/fusion/candidate-source-qualification-decision.json) preserves its limits and the separate strict result.

Localized repair used 2 model calls across 2 repair rounds; 2 rounds passed public verification. The [repair events](../benchmarks/fusion/candidate-source-qualification-events.json) retain each worker identifier, model and outcome.

The mixed-model policy passed all three full selections; the all-large control
passed two. Candidate actual cost was 54.5% lower, cache-neutral cost 81.8%
lower, and aggregate route time 49.2% lower. Candidate was faster in every pair.
Both localized candidate-state repairs passed public verification and their
selected artifacts passed all 32 full tests.

The original strict and cost-first gates failed because they also required the
control to pass every full suite. All other cost-first conditions passed. This
is an observed advantage on repeated development tasks, not a revised gate,
a causal claim or evidence from independent held-out tasks.

The run used 16 model calls and 32 native checks. New estimated spend: 60,451 microUSD ($0.060451); cumulative spend/reservation: 356,012,856; remaining $43.987144. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/candidate-source-qualification.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
