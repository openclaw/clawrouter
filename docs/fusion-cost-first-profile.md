# Prospective cost-first profile

This is a new three-pair study of the unchanged shared-edit-budget policy.
Initial candidate workers use Luna-low; control workers use Sol-medium. Both
arms use the same scoped workflow, source/context, per-worker four-edit cap,
compiler feedback and one Sol-medium local repair plus fresh fallback.

Before inference, the cost-first decision rule required both arms to pass all
full suites, at least 50% savings in actual and cache-neutral candidate cost,
aggregate candidate latency no worse than control, and no individual candidate
pair above 1.25 times its control latency. The original every-pair-faster gate
is reported separately. This does not regrade earlier failed gates.

Exactly three alternating pairs were fixed in advance, with all six selections
completed before full grading. No replacement samples or threshold changes were
allowed. Both arms use the same 27 public and 32 full tests, fixtures, cached
image and enforced 128 KiB request limit. The fixed resource ceilings were
35,656,965 microUSD, 24 model calls and 50 native checks, with at most two fresh
restricted compiler containers. No new image or dependency was downloaded.

These two development tasks have been exposed during earlier work. This is
confirmation on those tasks, not evidence of generalization to unseen work.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 4 | 14,425 | 29,341 | 39,031.799 |
| 1 | Control | 32/32 | 3 | 16,303 | 37,832 | 30,225.816 |
| 2 | Candidate | No public-pass selection | 4 | 10,939 | 25,855 | 27,171.096 |
| 2 | Control | 32/32 | 2 | 9,127 | 20,222 | 12,613.498 |
| 3 | Candidate | 32/32 | 2 | 433 | 958 | 7,076.901 |
| 3 | Control | 32/32 | 4 | 20,635 | 45,442 | 40,776.539 |

Strict gate: **failed**. Candidate full-pass selections 2/3; control 3/3. Candidate faster in 1/3 pairs.

Cost-first profile: **failed**. [The frozen decision record](../benchmarks/fusion/cost-first-profile-decision.json) preserves its limits and the separate strict result.

The configured localized repair ran 3 times; 0 resulting corrections passed public verification. The [repair events](../benchmarks/fusion/cost-first-profile-events.json) retain the invoked model, configured effort and admission outcome.

The profile did not qualify. Candidate pair 2 produced no public-pass selection,
while every control selection passed full grading. Both candidate local repairs
failed compilation; one was rescued by whole-task fallback, and the other
fallback also failed. The control's one local repair failed too, but its fallback
passed. Aggregate candidate cost was lower, but the reduction was below the
required 50% in both measures. Candidate latency also exceeded the per-pair
limit in pairs 1 and 2. Lower averages do not offset these failures.

The run used 19 model calls and 38 native checks. New estimated spend: 71,862 microUSD ($0.071862); cumulative spend/reservation: 355,700,934; remaining $44.299066. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/cost-first-profile.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
