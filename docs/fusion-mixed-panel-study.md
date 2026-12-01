# Mixed-panel fusion development result

Two further fresh draws confirmed the development gain: fusion and full strong
both passed 20/20, direct strong 18/20, and tiny 15/20. These are repeated trials
on the same ten tasks, not twenty new tasks. The first draw and confirmation are
reported separately below.

## Initial mixed-panel draw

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
the original 30 unseen tasks × 3 trials production gate remains unmet. Two further fresh draws are recorded below; they keep the full panel and reverse
workflow order between trials.

## Two-trial confirmation

The policy, ten task identities, source/test partitions, models, request limits,
and acceptance gates stayed fixed. All 80 candidates were selected before any
full grading. Strong ran before fusion in the first trial; fusion ran first in
the second. Both trials passed all ten tasks for fusion and full strong; each
had one direct-strong failure. Tiny passed eight then seven.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 15/20 | $0.012210 | $0.030310 | 146.977 s |
| strong before review | 18/20 | $0.059802 | $0.257838 | 181.636 s |
| full strong workflow | 20/20 | $0.532455 | $0.687953 | 487.486 s |
| targeted fusion | 20/20 | $0.346367 | $0.326411 | 341.397 s |

Fusion used 34.9% less billed cost and 52.6% less normalized cost than the
full strong workflow. Summed workflow time was 30.0% lower. Alternating order reduces
one source of timing bias but does not turn this small development panel into
a production latency benchmark. Strong before review remained much cheaper and
faster, but missed the Gitcrawl consistency task in each trial. Choose the extra
review only where those additional successes justify its cost.

All frozen gates passed in the aggregate. The two trials each passed every
fusion task and preserved every strong success; the data retains their separate
costs, timings and all four per-origin-study groups. Across the initial draw and
confirmation, fusion and full strong passed 30/30 observations on ten distinct
tasks. Repeated exposure still cannot establish unseen-task generalization.

The confirmation used 98 unique calls costing $0.878822, within the unchanged
$20 hard run cap. Local Swarm ledger replay settled all charges with zero reserved
or uncertain balance. Receipt validation accepted 79 complete native projections
and rejected 395 corrupted variants. One tiny candidate failed compilation and
remains counted as a failure; its incomplete observation was not admitted as a
valid Swarm evaluation. No row was dropped from the comparison.

Offline replay matched 40 reviewed workflows and 56 review stages. Separately,
the public direct-review helper reproduced all 20 fusion workflows and 22 direct
review stages, including exact request bodies, selected artifacts, public verdicts
and cost. The initial draw also matched that public helper for all ten workflows
and eleven stages. These replay checks made no new model calls.

The only runner change raised its summary limit from 12 to 20 units. Historical
source hashes were checked, allowing only that exact replacement; the final
launcher then pinned all current sources. Native fixture qualification was
reused without changing tests, model inputs or selection logic. Fusion remains
opt-in; the 30 unseen tasks × 3 trials production gate is still unmet.
