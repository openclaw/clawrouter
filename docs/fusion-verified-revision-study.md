# Verifying completed worker revisions

Fusion passed 6/6 trials, matching the strong-only workflow, while tiny-only
passed 3/6. It failed the billed-cost and time gates: fusion cost 8.7% more and
its summed workflow time was 55.0% longer. Normalized cost was 20.6% lower.
This is a quality recovery on exposed development tasks, not a qualified policy.

The [previous study](fusion-requirement-first-study.md) showed that a correct
mentor diagnosis could still produce an incomplete worker fix. This experiment
adds one bounded review of the completed revision. Fresh candidates and fewer
repetitions prevent attributing the score difference to that change alone.

| Task and policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Gitcrawl quota: tiny | 0/2 | $0.001086 | $0.004136 | 19.346 s |
| Gitcrawl quota: strong workflow | 2/2 | $0.101383 | $0.116141 | 62.043 s |
| Gitcrawl quota: fusion | 2/2 | $0.103669 | $0.087929 | 94.903 s |
| Markdown: tiny | 1/2 | $0.004906 | $0.006184 | 38.072 s |
| Markdown: strong workflow | 2/2 | $0.070538 | $0.078898 | 85.720 s |
| Markdown: fusion | 2/2 | $0.082330 | $0.070908 | 150.192 s |
| vCard: tiny | 2/2 | $0.000803 | $0.001342 | 14.152 s |
| vCard: strong workflow | 2/2 | $0.009262 | $0.017274 | 26.702 s |
| vCard: fusion | 2/2 | $0.011000 | $0.009758 | 25.257 s |
| **All tasks: tiny** | **3/6** | **$0.006795** | **$0.011662** | **71.570 s** |
| **All tasks: strong workflow** | **6/6** | **$0.181183** | **$0.212313** | **174.465 s** |
| **All tasks: fusion** | **6/6** | **$0.196999** | **$0.168595** | **270.353 s** |

## Policy and controls

Each trial starts with a fresh tiny draft and at most one public-test repair.
The strong mentor reviews that candidate; the tiny worker can revise it, repair
one public failure, and recover one explicitly rejected edit batch. If this
pass produces a non-null worker revision, a second bounded mentor pass reviews
that output. Empty first reviews and rejected final artifacts do not trigger
this additional pass.

If both initial tiny attempts produce no artifact, the policy independently
generates a fresh strong draft and runs the strong mentor workflow. It charges
both rejected tiny attempts and the complete fallback. It never copies the
strong control's answer. Neither initial fallback nor rejected-edit recovery
was invoked in this run, so their validation here remains synthetic.

The strong control independently generates its own draft, permits one public
repair, then uses a strong mentor and strong worker. It has a six-call ceiling;
fusion has a ten-call ceiling. This compares complete policies with different
call budgets, not identical workflows. Both use the same requirements-first
review instruction and unchanged original source, public tests, and full tests.

The three tasks were already exposed in prior experiments. Two repetitions
produce six paired units, not six independent tasks. All 18 outputs were fixed
before full grading. Only public feedback and artifact admission could affect
selection. All attempts count, including the shared tiny chain in each
corresponding policy total. The shared calls are billed once in actual spend.

## What the additional pass did

Four first-pass worker revisions received a second review. Three received
another tiny revision; one review was empty and retained the first revision.
Both vCard trials stopped after the first empty review. Every final fusion
candidate passed the full tests, rescuing all three tiny failures and preserving
all six strong successes in this small run.

The frozen acceptance gates still required all fusion trials to pass, no lost
strong successes, at least 10% savings in both cost measures, and no more than
20% extra workflow time. The quality and normalized-cost gates passed. Billed
cost and workflow time failed, so the overall decision remains **not accepted**.

## Accounting and verification

The 41 unique calls cost $0.378182. Models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, both with low reasoning effort, through one provider.
Normalized cost removes cache discounts; billed and normalized savings are
separate measurements. Workflow time sums generation and public verification,
excluding warmup and final full grading. Fusion's extra full-context reviews
are a concrete cost and latency target for the next experiment.

Offline replay matched all 12 reviewed policy outcomes and 27 review/revision
stage requests, decoded artifacts, and complete policy costs. It added no
provider or native-test calls. Pinned `autoresearch-swarm` checks reconciled
every call with zero reserved or uncertain charges. Its receipt validator
accepted 18 complete result projections and rejected 90 corrupted variants.
These checks exercise local accounting and schema validation, not authenticated
Swarm execution, scheduling, or scientific promotion.

The [recorded data](fusion-verified-revision-study.json) contains every selected
outcome, unique call charge, and frozen acceptance result. No gateway mode,
routing default, deployment, or production qualification changes.
