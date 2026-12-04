# Strong mentor, tiny implementer

A strong diagnosis followed by a tiny implementation matched the strong-only
repair control across seven exposed tasks, with three trials per task. On four
tasks, all tiny drafts were already correct: reviewing them added cost without
improving the measured result. Removing the
diagnosis on the Gitcrawl task produced no successful repairs. This supports a
local collaboration effect; it does not qualify a general routing policy.
The [recorded data](fusion-mentor-worker-study.json) includes the failed first
attempt, retry replay, fresh repeat, diagnosis-removal control, and transfers to
six different tasks.

## Results

Each row represents three trials, except the final breadth row, which covers
three tasks and nine trials. The first four rows reuse the same three failed
Gitcrawl anchors. One Markdown anchor, two vCard anchors, all three index
anchors, and all nine breadth anchors already passed. Every strong-control
selection passed.

| Phase | Candidate full passes | Candidate cost | Strong-control cost | Candidate normalized cost | Strong normalized cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cached mentor, tiny implementation | 2/3 | $0.045749 | $0.112657 | $0.121919 | $0.176992 |
| Same outcomes, one public-feedback retry | 3/3 | $0.048113 | $0.112657 | $0.123839 | $0.176992 |
| Fresh mentor and independent fresh strong control | 3/3 | $0.047428 | $0.113584 | $0.123594 | $0.177899 |
| No diagnosis, tiny implementation | 0/3 | $0.037318 | $0.113584 | $0.063979 | $0.177899 |
| Markdown transfer, fresh controls | 3/3 | $0.044079 | $0.107865 | $0.061026 | $0.103801 |
| vCard transfer, fresh controls | 3/3 | $0.011559 | $0.020296 | $0.017279 | $0.020945 |
| Index transfer, all tiny drafts already correct | 3/3 | $0.046223 | $0.126831 | $0.072558 | $0.121673 |
| Breadth transfer, all tiny drafts already correct | 9/9 | $0.041742 | $0.128850 | $0.108939 | $0.151262 |

The Gitcrawl fresh repeat reduced recorded model cost by 58.2% and normalized cost by
30.5%. Its summed workflow duration was 107.391 seconds versus 133.293 seconds
for the strong control, 19.4% lower. These are descriptive totals, not latency
service guarantees. The first successful retry replay was 4.8% slower than its
strong control; the cheaper policy was not faster in every phase.

The eight phases made 83 new provider calls costing $0.581023 in total.
Policy totals in the table also charge cached anchors and diagnoses. Reusing a
receipt avoids a second provider charge; it does not make that policy step free.
Normalized cost uses recorded tokens without cache discounts. Workflow duration
sums recorded generation and public-verification time, including reused step
durations, and excludes final full grading.

## What changed

The task repairs GitHub App acquisition after REST requests exhaust or outlive a
quota snapshot. It comes from Gitcrawl commit
[`7fab961`](https://github.com/openclaw/gitcrawl/commit/7fab961833229bf3ac932d849f0c165e5b93252e).
The three cached anchors passed the public check but failed the full check.

The mentor is `gpt-6.1-terra`; the implementer is `gpt-6-luna`. Both use low
reasoning effort through one provider. The mentor returns concrete findings
with source quotes. The implementer receives the task, current source, original
source reference, public tests and findings, then emits anchored edits.

The first phase reused three strong diagnoses and their matched strong repairs.
Two tiny implementations passed the full check. The third failed compilation
because it used `fmt` without importing it. The second phase froze a policy that
retries a decodable public failure once with the tiny model. It retained both
successful outcomes and repaired the compiler failure for $0.002364. No hidden
result selected that retry.

The third phase froze that policy before new calls. It generated new mentor
findings, new tiny implementations, and independent new strong-review/repair
controls for all three anchors. Every selected repair passed. No public retry
was needed. There were 12 new provider calls in this phase.

The fourth phase removed the diagnosis. It used the same tiny revision request
builder, current source, task, public context, and one-public-retry allowance,
but supplied an empty findings list and made no critic call. All three outputs
passed publicly and failed the full check. The ablation was run after observing
the third phase, so it remains an exposed follow-up rather than a new holdout.

## Transfer to Markdown integrity

The fifth phase used Clawdex commit
[`e689659`](https://github.com/openclaw/clawdex/commit/e689659e161ef32c966b364fe0811e376d5302a9).
Before inference, its unchanged parent and reference passed the required
failure/success checks on both public and full test suites. A separate vCard
candidate failed public compilation and remained excluded from this phase.

All three cached tiny-model drafts were retained, including one that already
passed the full check. Their complete earlier attempt chains were charged to
each policy. Final edits were reproduced from the original responses and all
three anchors passed a new public preflight before the experiment was frozen.

Fresh strong-mentor/tiny-worker and strong-control workflows both passed 3/3.
The mentor policy preserved one success and rescued two failures. It used one
public-feedback retry in each of two trials, with no hidden result selecting a
retry. Its model cost was 59.1% lower, normalized cost was 41.2% lower, and summed
workflow time was 200.913 seconds versus 229.541 seconds, 12.5% lower. This phase
made 14 new calls; it did not repeat the diagnosis-removal control on this task.

## Transfer to vCard parsing

The sixth phase used Clawdex commit
[`b34f23a`](https://github.com/openclaw/clawdex/commit/b34f23aa37f44f78e8de653955e41459878bc876).
Its initial public slice failed compilation because removing unselected tests
left six unused imports. A separate, model-free correction removed only imports
identified by matching compiler diagnostics. The full author tests and their
recorded results remained unchanged. The corrected public parent failed and
reference passed before the task was admitted.

All three cached tiny-model drafts were retained; two already passed the full
check. Fresh mentor/tiny-worker and strong-control workflows both passed 3/3,
preserving two successes and repairing one failure. No public retry was needed.
The mentor policy cost 43.0% less, or 17.5% less without cache discounts. Summed
workflow time was 56.324 seconds versus 55.852 seconds, about 0.8% slower. This
phase made eight new calls and did not repeat the diagnosis-removal control.

Across the first three fresh comparisons, both policies passed all nine trials, and
the mentor policy cost less on each task. These are three tasks across two
repositories, not nine independent problems or a statistical noninferiority
result.

## Transfer to contact indexing

The seventh phase used Clawdex commit
[`d2b9bfe`](https://github.com/openclaw/clawdex/commit/d2b9bfeb7df6392a25c5045995bc163c15b7f967).
The public slice retained the apple and discord cases of the author's
same-name contact test; the full suite also included google and x. All 27
original test functions and the full table source were preserved. Before
inference, the parent failed and the reference passed both public and full
checks, with exact row identities and no skips.

This phase ran the opt-in [mentor workflow](fusion-mentored-workflow.md), pinned
to the exact reviewed module bytes, through the native benchmark adapter.
All three cached tiny drafts, mentor selections, and strong-control selections
passed. There were no rescues, harms, or public retries. One unusable strong
revision retained its already-correct anchor under the existing control policy;
its failed attempt remained charged.

The tiny-only baseline cost $0.005874 and took 40.842 seconds. The mentor policy
cost $0.046223 and took 102.653 seconds, versus $0.126831 and 115.768 seconds for
the strong control. Although mentoring cost 63.6% less than strong review, it
cost about 7.9 times the tiny-only baseline without improving this task's
measured quality. The 12 new calls cost $0.161306. Grounded source quotes did
not establish that a proposed revision was necessary.

Across all four fresh comparisons, both policies passed twelve trials. The
fourth task supports workflow integration and successful preservation, not an
additional quality gain. It argues against unconditional mentor calls.

## Transfer across three additional tasks

The eighth phase froze all additional distinct cached tasks with an original
three-trial tiny-model study, using the earliest eligible study for each task.
It did not select tasks or individual drafts by their prior scores. Four
candidates entered qualification; three passed:

| Task | Tiny-only passes | Mentor passes | Strong-control passes | Tiny-only cost | Mentor cost | Strong-control cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Clawdex empty contact pages ([968fad2](https://github.com/openclaw/clawdex/commit/968fad24fe4384012bb8dee3465bf59ae4d20713)) | 3/3 | 3/3 | 3/3 | $0.002012 | $0.009654 | $0.044766 |
| Gitcrawl numeric provider IDs ([dab4d84](https://github.com/openclaw/gitcrawl/commit/dab4d849f9562306da41267cda2b2fd6868a41a8)) | 3/3 | 3/3 | 3/3 | $0.008999 | $0.013016 | $0.031544 |
| Gitcrawl review pagination ([3c9e6d5](https://github.com/openclaw/gitcrawl/commit/3c9e6d58548fa2655189b268a04e25f0ff586c0e)) | 3/3 | 3/3 | 3/3 | $0.002418 | $0.019072 | $0.052540 |

Clawdex and review-pagination public slices initially retained unused imports.
A separate compiler-diagnostic correction removed only those imports; their
full author tests and prior full-suite receipts remained unchanged. The
Crawlkit candidate remained excluded because its tests referenced fields
missing from the original parent. No production shim or replacement task was
introduced. All admitted tasks passed the parent-fail/reference-pass gate for
both public and full suites before inference.

The same pinned public mentor helper ran through the native adapter. All nine
cached tiny drafts were reproduced and publicly checked before freezing the
comparison. Final full grading followed all selections. Every tiny draft,
mentor selection and strong-control selection passed. No rescue, harm or
public retry occurred. Both reviewers returned no actionable findings for
all three numeric-ID drafts, so those arms retained the drafts without a
revision.

The mentor policy cost $0.041742, 67.6% less than strong review but 3.1 times
the tiny-only baseline. Normalized costs were $0.108939 versus $0.151262,
28.0% lower overall. That saving was not universal: numeric-ID mentoring
cost $0.057816 without cache discounts, slightly above the strong control's
$0.057480. Summed workflow time was 185.801 seconds versus 213.108 seconds,
12.8% lower, while tiny-only took 81.402 seconds.

The phase made 30 new provider calls costing $0.143734. Every call was audited
against its reservation and settled through a local replay of the native
Autoresearch Swarm BudgetLedger. The replay ended with zero reserved or
uncertain spend and rejected changed duplicate settlement and overspending.
This checks accounting; it does not demonstrate live Swarm scheduling,
authenticated workers or promotion.

Across the seven distinct exposed tasks, mentor and strong-review selections
passed 21/21; the cached tiny drafts passed 15/21. Six rescues came from the
earlier three tasks. The four later tasks added preservation evidence, but
no additional quality gain. Unconditional mentoring remains unsupported.

## Limits and next gate

There are seven tasks, not twenty-one independent tasks. Their held-out tests were already
exposed during earlier research. No task was substituted, and failed or invalid
outputs remain in the results, but repeated experiments on these tasks cannot
establish general reliability or an unseen-task success rate.

The Gitcrawl tiny-only control repairs an existing strong draft. It is not a
from-scratch tiny-model baseline. The cached diagnosis phases also reuse the
same strong controls; their rows must not be pooled as independent evidence.
All experiments use OpenAI models, so they do not establish cross-provider gains.

A broader qualification must freeze several distinct tasks, include tiny-only
and strong-only controls, account for every call, and select retries using only
public evidence. A task with any lost strong success must remain a failure in
that comparison. This report changes no production default and deploys nothing.

Result and protocol hashes in the JSON identify the retained private receipts.
The public data contains aggregate measurements and per-trial outcomes, without
prompts, generated source or local environment paths. Hashes identify evidence;
they do not make the private experiment independently reproducible from this
report alone.
