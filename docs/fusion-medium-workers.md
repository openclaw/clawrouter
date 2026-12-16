# Prospective medium-effort tiny workers

This three-pair study changes only the tiny draft workers from low to medium
reasoning effort. Control, repair, data and decision rules remain unchanged.
Initial candidate workers use Luna-medium; control workers use Sol-medium. Both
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
35,656,977 microUSD, 24 model calls and 50 native checks, with at most two fresh
restricted compiler containers. No new image or dependency was downloaded.

These two development tasks have been exposed during earlier work. This is
confirmation on those tasks, not evidence of generalization to unseen work.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 2 | 1,402 | 1,256 | 10,207.900 |
| 1 | Control | No public-pass selection | 3 | 13,883 | 35,412 | 24,234.826 |
| 2 | Candidate | 32/32 | 2 | 668 | 1,193 | 7,934.974 |
| 2 | Control | No public-pass selection | 3 | 15,733 | 37,262 | 30,989.408 |
| 3 | Candidate | No public-pass selection | 3 | 6,935 | 17,895 | 15,708.156 |
| 3 | Control | No public-pass selection | 3 | 14,193 | 35,722 | 23,875.458 |

Strict gate: **failed**. Candidate full-pass selections 2/3; control 0/3. Candidate faster in 3/3 pairs.

Cost-first profile: **failed**. [The frozen decision record](../benchmarks/fusion/medium-workers-decision.json) preserves its limits and the separate strict result.

The configured localized repair ran 0 times; 0 resulting corrections passed public verification. The [repair events](../benchmarks/fusion/medium-workers-events.json) retain the invoked model, configured effort and admission outcome.

Neither profile qualified. Two candidate selections passed full grading, while
all control selections failed public verification. Candidate pair 3 had compile
failures in both files, so the single-file repair selector returned no hint; its
fresh whole-task fallback also failed. No localized repair ran in either arm.
The result does not establish reliable fusion or a causal benefit from medium
effort. It identifies multi-file failure handling as a remaining limitation.

The run used 16 model calls and 26 native checks. New estimated spend: 52,814 microUSD ($0.052814); cumulative spend/reservation: 355,753,748; remaining $44.246252. The historical unresolved reservation is unchanged.

[The audited result](../benchmarks/fusion/medium-workers.json) retains every
selection, price, artifact digest and the protocol hash. Costs are client
estimates, not invoice reconciliation. Route time includes generation,
coordination, source journaling and public native verification/cleanup; later
full grading is separate. All attempts settled and workspaces closed before
the audit. Raw source, request and verification receipts remain private.

Two repeated development tasks cannot establish generalization or a causal
policy improvement. Configured effort is evidenced by the frozen caller
implementation; it is not an independent provider attestation. No routing
default changes follow from this report.
