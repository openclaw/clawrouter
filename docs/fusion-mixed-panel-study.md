# Mixed-panel fusion development result

The unchanged [targeted-review policy](fusion-partial-revision-study.md) passed all
10 tasks in a fresh mixed-panel draw, matching the full strong workflow. Tiny-only
passed seven; strong before review passed nine. Fusion used 50.1% less billed
cost and 47.8% less normalized cost than the full strong workflow. This is a
development result on exposed or unresolved tasks, not production qualification.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 7/10 | $0.020406 | $0.018338 | 100.054 s |
| strong before review | 9/10 | $0.139244 | $0.127201 | 89.515 s |
| full strong workflow | 10/10 | $0.380834 | $0.326373 | 234.703 s |
| targeted fusion | 10/10 | $0.189851 | $0.170294 | 209.424 s |

Fusion cost more and took longer than strong before review, but recovered its one
failure. Neither dominates the other. The full strong workflow reached the same
10/10 result at higher cost. Fusion had 10.8% lower summed workflow time in this
draw; strong always ran first after the shared tiny draft, so this is descriptive
rather than an order-balanced latency comparison.

## Complete task panel

All three tasks from the [targeted-review study](fusion-partial-revision-study.md),
all four from its [transfer study](fusion-partial-review-transfer-study.md), both
[original-cohort tasks](fusion-original-transfer-study.md), and the additional
pull-history task were retained. No task was selected or dropped using this draw
or its final grades. The per-origin-study totals are in the [data](fusion-mixed-panel-study.json).

| Task | Tiny | Strong before review | Full strong | Fusion |
| --- | --- | --- | --- | --- |
| openclaw/gitcrawl@7fab961833229bf3ac932d849f0c165e5b93252e | fail | fail | pass | pass |
| openclaw/clawdex@e689659e161ef32c966b364fe0811e376d5302a9 | fail | pass | pass | pass |
| openclaw/clawdex@b34f23aa37f44f78e8de653955e41459878bc876 | pass | pass | pass | pass |
| openclaw/clawdex@d2b9bfeb7df6392a25c5045995bc163c15b7f967 | pass | pass | pass | pass |
| openclaw/clawdex@968fad24fe4384012bb8dee3465bf59ae4d20713 | pass | pass | pass | pass |
| openclaw/gitcrawl@dab4d849f9562306da41267cda2b2fd6868a41a8 | pass | pass | pass | pass |
| openclaw/gitcrawl@3c9e6d58548fa2655189b268a04e25f0ff586c0e | pass | pass | pass | pass |
| openclaw/octopool@b4c6de2610e67f3f97e388b9d583f565fe750309 | fail | pass | pass | pass |
| openclaw/clawdex@f166adaa64c584af6fae8d6264bb855f7a29e473 | pass | pass | pass | pass |
| openclaw/clawdex@9212baf1a062a789a6b522a5a12b21ec53f8f2af | pass | pass | pass | pass |

The existing native fixtures were qualified with the current cached toolchain:
36 new parent/reference stages and six exact reused pull-fixture stages. Source
and test partitions stayed unchanged. Every model saw the same allowed source,
read-only context and public tests; hidden tests and author solutions stayed out
of model inputs. No new downloads or compute resources were allocated.

## Protocol and checks

Each tiny draft gets at most one public-feedback repair. A strong model then
reviews and edits that artifact directly, again with at most one public repair.
If an allowed file remains byte-identical to its immutable original, exactly one
further direct review may run. That trigger never reads final grades and does not
require changing a correct file. Initial null artifacts use an independent bounded
strong fallback. All failed attempts remain charged.

All 40 final candidates were selected before any full grading. The independent
strong baseline and its subsequent full review were recorded separately. Every
arm had the same 96,000-byte serialized request ceiling; oversize requests stop
rather than truncate. All frozen acceptance checks passed, including preservation
of direct-strong successes. The prespecified direct-strong dominance check was
false because direct strong missed a fusion success.

The experiment made 50 unique calls costing $0.570685. Policy costs include their
full attempt chains; shared calls are billed once in experiment spend. Normalized
cost removes cache discounts. Workflow time excludes warmup and final grading.
Offline replay matched all 20 reviewed workflows and 27 review stages, including
request bodies, selected artifacts and cost, without new model calls.

Pinned local autoresearch-swarm BudgetLedger replay reconciled every charge with
zero reserved or uncertain balance. Its receipt validator accepted all 40 complete
native projections and rejected 200 corrupted variants. This uses Swarm accounting
and receipt validation, not live scheduling, worker authentication or automatic
promotion.

Keep fusion opt-in. One draw cannot establish reliability or generalization;
the original 30 unseen tasks × 3 trials production gate remains unmet. The next
confirmation keeps the full panel and reverses workflow order across fresh trials.
