# Direct review and edit

Combining review and editing into one strong-model call reduced cost, but lost
quality. Fusion passed 4/6 trials versus 6/6 for the full strong workflow. Its
model cost was 57.0% lower, normalized cost 58.4% lower, and summed workflow time
17.1% lower. The policy failed the quality and strong-success preservation gates.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 1/6 | $0.009764 | $0.014179 | 85.293 s |
| strong before review | 4/6 | $0.018525 | $0.075509 | 64.108 s |
| full strong workflow | 6/6 | $0.186782 | $0.213901 | 169.840 s |
| direct fusion | 4/6 | $0.080228 | $0.089000 | 140.873 s |

The faster strong baseline matters: fusion preserved its four successful
trials, but added no successful trials and cost 4.33 times as much. Lower cost
than the full strong workflow does not establish a useful quality-cost gain.

This fresh experiment followed the [focused verification study](fusion-focused-verification-study.md).
It used two repetitions of the same three exposed development tasks, with fresh
tiny and strong drafts. The models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, both at low reasoning effort.

After a tiny draft and at most one public-check repair, one strong call inspected
the task, immutable originals, current draft, and public feedback, then emitted
edits directly. One additional strong public-feedback repair was allowed.
If the initial tiny chain produced no admissible artifact, the policy could
generate an independent strong draft and run the bounded strong mentor workflow;
that fallback was not used in this batch. Failed calls remained charged and a
rejected final artifact could not silently revert to an earlier one.

The independent strong control used generation, optional public repair, and the
existing bounded strong review/revision workflow. Its initial candidate was
captured before review as a separate, faster comparator. Those calls were shared
with the full strong policy, not billed twice. All 18 primary candidates and six
initial strong candidates were fixed before full grading.

## Repeated entry-point omission

Both fusion failures were the quota-refresh task. Each selected artifact passed
the public tests but failed the full acquisition-after-repository-read check.
The edits handled expired quota in request dispatch, but left the acquisition
setup's direct quota check unchanged. The strong workflow corrected both trials.
This is evidence of incomplete implementation across entry points, not an
artifact-admission failure. No hidden feedback was used to repair these results.

An independent requirement-based verification step is a candidate follow-up;
this report does not claim that adding one will improve outcomes. More review
already added cost without reliable gains in earlier experiments.

## Verification and accounting

The run made 31 unique provider calls costing $0.267010. Policy totals include
their complete attempt chains; shared tiny calls are billed once. Normalized
cost removes cache discounts. Workflow time includes generation and public
verification, excluding warmup and final full grading.

Offline replay matched all 12 reviewed policies and their 16 review/edit stages,
including request bodies, decoded artifacts, and costs, without provider calls.
Pinned `autoresearch-swarm` checks reconciled every charge with zero reserved or
uncertain balance, validated 24 complete receipt projections, and rejected 120
corrupted variants. This uses the implemented local ledger and schema validators,
not authenticated remote scheduling or automatic promotion.

The [data](fusion-direct-review-edit-study.json) includes all 24 redacted rows,
acceptance gates, and provenance hashes. No gateway default, deployment, or
production qualification changes.
