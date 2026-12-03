# Requirements-first mentor review

Fusion passed 7/9 trials while the matched strong-only workflow passed 9/9.
It met the frozen cost and time thresholds but failed both quality thresholds.
Prioritizing task completion in the review prompt did not qualify the policy.

This fresh run follows the [matched-workflow study](fusion-matched-workflow-study.md).
Both reviewed arms received the same additional instruction: check every
requested behavior through actual entry points and call sites before secondary
hardening. Evidence, output schema, model choices, source, test partitions, and
six-call ceilings stayed the same. These are new generated candidates, not a
same-candidate prompt ablation; the score difference cannot be attributed to the
instruction alone.

| Task and policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Gitcrawl quota: tiny | 0/3 | $0.001866 | $0.007966 | 26.924 s |
| Gitcrawl quota: strong workflow | 3/3 | $0.154306 | $0.176387 | 94.514 s |
| Gitcrawl quota: fusion | 1/3 | $0.053602 | $0.050104 | 59.402 s |
| Markdown: tiny | 1/3 | $0.006274 | $0.009347 | 58.105 s |
| Markdown: strong workflow | 3/3 | $0.110966 | $0.123479 | 118.563 s |
| Markdown: fusion | 3/3 | $0.058733 | $0.052676 | 112.975 s |
| vCard: tiny | 3/3 | $0.001173 | $0.001982 | 20.117 s |
| vCard: strong workflow | 3/3 | $0.015958 | $0.025986 | 38.599 s |
| vCard: fusion | 3/3 | $0.017938 | $0.015984 | 50.384 s |
| **All tasks: tiny** | **4/9** | **$0.009313** | **$0.019295** | **105.146 s** |
| **All tasks: strong workflow** | **9/9** | **$0.281230** | **$0.325852** | **251.676 s** |
| **All tasks: fusion** | **7/9** | **$0.130273** | **$0.118764** | **222.760 s** |

## Two distinct failures

The first quota trial produced ambiguous edit anchors in both tiny generation
attempts. Both complete batches were rejected. The mentor API received a null
initial artifact and correctly made no review call. This policy has no
strong-model fallback for that condition. The null outcome remains a failure
in the nine-trial denominator; it did not reach full grading.

In the third quota trial, the mentor correctly identified the missing quota
refresh after the repository read. The tiny revision added refresh and recheck
logic but still returned the original error after a successful recheck. Public
tests passed, while the full test for the requested behavior failed. Diagnosing
the defect did not ensure the worker completed the fix.

All four tiny successes were preserved, and fusion rescued three tiny failures.
It nevertheless lost two successes relative to the strong workflow. Neither
reviewed arm invoked its optional rejected-edit recovery stage in this run;
that stage does not recover a null initial artifact.

## Controls and accounting

The protocol was frozen before generation, and all 27 outputs were selected
before full grading. Only public feedback could request a repair. Every attempt
was charged, including the two rejected initial batches. Shared tiny calls were
billed once and included in both dependent policy totals.

The 52 unique calls cost $0.411503. Normalized costs remove cache discounts.
Workflow times sum generation and public verification, excluding warmup and
final full grading. The models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, both with low reasoning effort, through one provider.
The strong workflow used the strong model for every stage; fusion used it for
review and the tiny model for generation and revision.

The frozen gate required all fusion trials to pass, no lost strong successes,
at least 10% savings in both cost measures, and at most 20% extra workflow time.
The last three conditions concerning cost and time passed; both quality
conditions failed. These are three previously exposed tasks with three
repetitions each, not nine independent tasks or unseen validation.

An offline replay matched all 18 reviewed policy outcomes, 30 review/revision
request bodies, decoded artifacts, and policy costs through the public API.
The null-initial workflow made no review call. Replay added no provider or
native-test calls. The [recorded data](fusion-requirement-first-study.json)
contains every selected outcome and unique call charge.

Pinned `autoresearch-swarm` ledger replay reconciled all 52 calls with zero
reserved or uncertain charges. Its validator admitted 25 complete native-result
projections and rejected 125 corrupted variants. The two null outcomes remained
ineligible for complete-receipt projection and remained failures in the study.
These are local accounting and schema checks, not authenticated Swarm execution
or scientific promotion.

The next useful mechanism tests are an explicit fallback for missing initial
artifacts and a bounded review of the worker's completed revision. This study
does not change the gateway's routing modes or qualify a default policy.
