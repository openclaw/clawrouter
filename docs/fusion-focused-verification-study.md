# Focused verification and the cost of extra review

Focused fusion passed 5/6 trials versus 6/6 for the strong-only workflow.
It cost 7.1% more and took 55.5% longer. Normalized cost was 20.3% lower.
The policy failed the original acceptance gates and is not qualified.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 1/6 | $0.006896 | $0.013277 | 74.163 s |
| strong workflow | 6/6 | $0.189155 | $0.220261 | 197.730 s |
| focused fusion | 5/6 | $0.202668 | $0.175624 | 307.482 s |

This fresh run followed the [bounded verification study](fusion-verified-revision-study.md).
It kept the first full-context mentor review, then attempted a smaller second
review covering changed Go functions, their syntactic callers/callees, and
file-level declarations. Excluded changed functions, oversized contexts, or a
request larger than full review kept the full-context fallback. The context
was explicitly a one-hop name-match approximation, not a resolved call graph.

Only two of five second reviews used focused context. The model choices,
low reasoning effort, six-call strong ceiling, ten-call fusion ceiling,
public/full test partitions, and acceptance thresholds were unchanged. Two
repetitions of three already exposed tasks produced six paired units. Fresh
drafts prevent treating this as a same-candidate context ablation.

## A wrong reference caused the vCard failure

The experimental focused adapter compared the worker revision with its initial
tiny draft and labeled that draft as original behavior. The task's real original
code preserved progress through invalid UTF-8 with a one-byte fallback. The tiny
draft had introduced an error instead. The first full-context mentor corrected
that behavior; the second focused review treated the erroneous tiny draft as
the reference and requested the error again. Its final revision failed both
invalid-UTF-8 regression tests.

The reference boundary has been corrected in the private experiment code to
use immutable task originals. Native regression coverage checks the original
and current fragments. That fix does not change these recorded outcomes, and
no paid rerun of the corrected policy is included here.

## Zero-call check of the earlier run

Before another paid experiment, all six strong pre-review baselines and all six
fusion pre-second-review outputs from the earlier bounded verification study
were selected and graded against its unchanged full tests. This is a post-hoc
analysis of saved artifacts, not fresh generation or a qualified new policy.
The original study's outcomes remain unchanged.

| Saved earlier outputs | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| strong before review | 4/6 | $0.018065 | $0.075049 | 67.085 s |
| fusion before second review | 6/6 | $0.106850 | $0.094070 | 174.436 s |

All six earlier fusion first-pass candidates already passed. The second pass
rescued none of them. The saved first-pass policy cost 41.0% less and used 55.7%
less normalized cost than that study's complete strong workflow, with nearly
identical summed time. Its strong initial baselines passed only 4/6, while the
complete strong workflow passed 6/6. This is useful evidence against assuming
that more review improves every candidate. It does not establish reliable
first-pass fusion: earlier fresh single-pass runs had failures.

## Verification and accounting

The focused run made 46 unique calls costing $0.391823. All 18 candidates were
selected before full grading; no hidden results entered selection. Shared tiny
calls were billed once and included in both dependent policy totals. Normalized
cost removes cache discounts. Workflow time includes context extraction,
generation, and public verification, excluding warmup and final full grading.

Offline public-API replay matched 12 policies and 31 review/revision stages,
including the stored focused context. Separate pinned `autoresearch-swarm`
checks reconciled every charge with no reserved or uncertain amount, admitted
18 complete receipt projections, and rejected 90 corrupted variants. These are
local ledger/schema checks, not authenticated Swarm scheduling or promotion.

The saved-prefix check used no provider calls and preserved complete native
receipts for all 12 outcomes. The [data](fusion-focused-verification-study.json)
includes both analyses and their provenance hashes. No gateway default,
deployment, or production qualification changes.
