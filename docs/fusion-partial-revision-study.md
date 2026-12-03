# Review unchanged paths only when needed

The targeted follow-up policy passed 6/6 trials, matching the full strong
workflow at 18.2% lower model cost and 38.7% lower normalized cost. Summed workflow
time was 7.4% lower. It passed the frozen development gates; it is not qualified
for production.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 1/6 | $0.007274 | $0.012060 | 72.867 s |
| strong before review | 4/6 | $0.018390 | $0.075375 | 61.249 s |
| full strong workflow | 6/6 | $0.189729 | $0.220753 | 187.119 s |
| targeted fusion | 6/6 | $0.155243 | $0.135381 | 173.326 s |

Fusion preserved all four initial strong successes and passed the two trials
that initial strong drafts failed. That improvement costs substantially more
than the initial strong baseline. The useful comparison here is equal observed
quality against the full strong workflow, not a claim that fusion is cheapest.

## The policy

Start with a tiny draft and at most one public-check repair. A strong model then
reviews and edits it directly, with at most one public-check repair. Compare that
result with the immutable task originals. If any allowed source file is still
byte-identical, allow one further strong review/edit pass, again with at most one
public-check repair. The prompt identifies the unchanged paths and asks the model
to trace their entry points and direct checks. It explicitly permits leaving
correct code unchanged.

The trigger uses source bytes, not full-test outcomes. A rejected final artifact
remains rejected and cannot silently revert to an earlier candidate. An initially
missing tiny artifact uses the existing independent strong fallback; that branch
was not used in this batch. All failed attempts remain charged.

This is a narrow response to the entry-point omissions in the
[direct-edit study](fusion-direct-review-edit-study.md). It does not prove that
unchanged files generally predict a defect. Bugs can remain in changed files,
and many correct fixes legitimately leave allowed files untouched.

## What the run establishes

Two repetitions of three already exposed tasks produced six paired units. Every
draft was newly generated. Only the two quota-task trials triggered the extra
review, and both final candidates passed. The two other tasks passed without it.
This is not a same-draft ablation against the previous run, and it does not
establish how much of the improvement came from the trigger versus new samples.

The tiny and strong models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, both at low reasoning effort. The independent strong
control retained its bounded generation, public repair, and strong mentor
workflow. Its initial candidates were also captured as a faster comparator.
All 18 primary and six initial strong candidates were fixed before full grading.

The original gates required every fusion trial to pass, preservation of strong
successes, at least 10% lower billed and normalized costs than the full strong
workflow, and no more than 20% additional workflow time. All passed. Broader
transfer and the separate unseen-task production gate remain open.

## Verification and accounting

The run made 33 unique calls costing $0.344972. Policy totals include their
complete attempt chains. Shared tiny calls and initial strong calls are billed
once. Normalized cost removes cache discounts. Workflow time includes generation
and public verification, excluding warmup and final full grading.

Offline replay matched all 12 reviewed policies and 18 review/edit stages,
including exact request bodies, artifacts, and costs. An additional audit checked
every coverage trigger against the saved first-pass artifact and immutable
originals. All 33 charges reconciled through the pinned `autoresearch-swarm`
ledger with zero reserved or uncertain balance. Its offline schema checks
validated 24 receipt projections and rejected 120 corrupted variants. These are
local validators, not authenticated remote scheduling or automatic promotion.

The [data](fusion-partial-revision-study.json) contains all 24 redacted rows and
provenance hashes. No gateway default, deployment, or production qualification
changes.
