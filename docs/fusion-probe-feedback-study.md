# State-probe feedback for small-model repairs

Executable feedback recovered measured error behavior in one of three
small-model draws; the matched requirements-only control recovered none.
All six attempts still failed the complete task contract. This is a narrow,
post-hoc lead for better feedback, not a demonstrated Fusion quality gain.

The [complete observations](fusion-probe-feedback-study.json) retain every call,
including an invalid edit, all five executable artifacts, costs, state outcomes
and original test verdicts. This experiment added $0.010029 in model charges.

## Paired design

The experiment reuses one public-passing draft from the
[mirror compatibility study](fusion-go-mirror-study.md), generated during the
requirements/control-flow follow-up. Its inherited cost is $0.004507. That cost
appears in each hypothetical workflow total but was not charged again to the
campaign.

Each arm uses `openai/gpt-6-luna`, low reasoning, at most 8,192 output tokens and
exactly one call per draw. Both receive the same current source, original source,
author request and public tests. The treatment also receives outcomes from the
[eight-state diagnostic](fusion-state-consensus.md): original/reference
agreement, the current draft's mismatches and intentional control differences.
Evidence is bound to the exact seed source hash. The three paired draws alternate
arm order; all complete-task grading follows all six model calls.

The state probes were designed after this failure was known, and reference
outcomes were deliberately supplied to the treatment. This is neither blind
evaluation nor a fresh-task comparison. The two arms isolate added outcome
evidence, not multi-model collaboration.

## All attempts

| Draw | Review | New model cost USD | Artifact / public checks | State behavior | Complete task |
| --- | --- | ---: | --- | --- | --- |
| 1 | requirements | 0.001688 | pass | fail | fail |
| 1 | state probes | 0.001602 | pass | fail | fail |
| 2 | state probes | 0.001711 | pass | pass | fail |
| 2 | requirements | 0.001656 | pass | fail | fail |
| 3 | requirements | 0.001643 | invalid edit | not executable | not executable |
| 3 | state probes | 0.001729 | pass | fail | fail |

The invalid control edit had a non-unique source anchor. No public, state or
complete-task execution was possible for it; it remains a failed attempt in the
three-draw denominator. Requirements-only cost $0.004987 total; probe feedback
cost $0.005042. These small samples do not support a cost or latency advantage.

All five executable artifacts passed the three public tests and failed the
deleted-tracked-branch test in the complete four-test fixture. A separate
zero-inference replay ran the unchanged eight-state probe against each artifact:
five native executions and 40 new observations. It reused the original/reference
control receipts by exact hash, rather than rerunning unchanged controls.

The second probe-fed draft preserved all six consensus states and both intended
untracked-branch outcomes. The other four artifacts silently succeeded in both
deleted/tracked cases. All 40 observations preserved HEAD.

## Why the behavioral recovery still fails

The second probe-fed draft checks the configured tracking remote and returns an
error for the missing branch. Its observed error is:

```text
remote branch "main" is unavailable (configured remote "origin")
```

The complete-task test requires the substring:

```text
tracked remote branch origin/main is missing
```

The outcome probe measures error presence and HEAD preservation; it does not
test the required error text. Its successful verdict therefore cannot replace
the complete-task result. The reference implementation and its test contract
remain authoritative. No test was weakened or reclassified to award a pass.

## Interpretation and accounting

Adding concrete outcome evidence produced one behavioral recovery versus zero
in three matched control draws. The observation is too small and exposed to
establish repeatability, and complete-task recovery remains zero in both arms.
Do not promote a policy or claim working Fusion from this result. Further
mirror prompt retries are stopped; future validation needs independently
defined task contracts and fresh tasks.

The campaign balance after all six calls is $338.229723 of $400, with
$61.770277 remaining and zero outstanding model reservations. Every call was
settled once; the previous seed charge was not duplicated. The state replay
added no inference charge. No production routing, provider behavior or
deployment changed.
