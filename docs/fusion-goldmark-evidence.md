# Cheap-first repair: Goldmark development evidence

Use medium reasoning for the cheap worker in this experimental path. Keep a
fresh strong fallback after public verification rejects a draft and its one
repair. These are development settings, not a new serving default.

## Why keep reasoning in the small worker?

A fixed eight-call comparison used `gpt-6-luna` with `medium` or `none` effort:
two repeats on each of two previously exposed Go repair cases. Only effort and
request identifiers changed; the order was fixed and balanced across conditions.

| Cheap-worker effort | Full-test passes | Calls |
| --- | ---: | ---: |
| `medium` | 4 | 4 |
| `none` | 0 | 4 |

The no-reasoning attempts included two compilation failures, one wrong repair,
and one test timeout. They finished model inference faster, but lost correctness.
For the pretty-printing draft, mean model time was 17.345 seconds with medium
versus 11.564 without reasoning; for the regexp revision it was 32.693 versus
3.340 seconds. These are model-call times, not end-to-end workflow latency.
Two tasks with repeated draws do not establish a population success rate.

The eight new calls cost 17,308 microUSD ($0.017308) using recorded usage and
frozen tariffs. Existing draft costs are included in complete repair-policy
comparisons but were not charged again in this experiment. This is not an
independently reconciled provider invoice.

Protocol: `ee323e5ed3860e6b1c0d4f8633ba1d0a33076c3f09999a48fa65e66802933172`.
Result: `ea521c8376ed0525a7596816049b26d1259c43056b226089a414ea183fbb608f`.

## Goldmark qualification and frozen policy

The next comparison uses the parent of Goldmark's
[blank-line indentation fix](https://github.com/yuin/goldmark/commit/b4539c476eefce36a9dc7196380862a3adee9485):
`aefb206d5ca3fce19f5f52fb241b6bf5256de574`. Source bytes came from existing
module archives and were matched to Git blob identities. This reconstructs the
selected root-package dependency closure, not the complete repository.

The original 18 root tests and three fixture files remain unchanged. Two of the
14 upstream regression variants are public (plain and blockquote); 12 are held
back from model prompts and selection. The parent fails both public variants
and four hidden variants. The upstream repair passes all variants. The full
panel records 52 terminal test events, including subtests; that is not 52
independent repair tasks.

The original `TestManyCommentPerformance` retains its five-second assertion.
One earlier qualification attempt failed it. Three later predeclared isolated
observations and the four panel checks passed. This is a narrow timing margin,
not proof of stable performance. A performance failure stops further model
spending and invalidates quality scoring for that run; its receipt is retained.

The model protocol was frozen before dispatch:

1. Independent `gpt-6.1-terra`, low-effort control on the original task.
2. `gpt-6-luna`, medium-effort draft on the same task.
3. One Luna revision using public feedback only, if the draft is rejected.
4. One fresh Terra fallback on the original task, if the revision is rejected.

The exact published `runVerifiedWorkflow` selects the cascade result. Full
checks run only after selection and cannot trigger another repair. The first
cheap artifact, independent strong control and selected cascade artifact are
all graded. Shared calls count once in physical spend and in each policy that
uses them. Invalid artifacts, failures and paid rejected attempts stay in the
record. At most four provider calls and seven distinct native checks are allowed.

Recorded-input exclusion checks matched 30,161 evidence files before dispatch.
They detect prior recorded exposure, not pretraining contamination or an unseen
population sample. The task and split were selected during development, so the
result remains exploratory. No model weights, routing default or deployment
change follows from it.

Protocol: `6675645c0eb4dd42cb71ae1ef453791f19ec919289e49dc0eed5eda98665eb87`.

## Result

All three policy rows passed the full 52-event panel. The cascade accepted the
first cheap draft, so no repair or fallback call was made.

| Policy | Full panel | Actual model cost, microUSD | Cache-normalized model cost, microUSD |
| --- | --- | ---: | ---: |
| Cheap draft | Pass | 4,204 | 3,625 |
| Independent strong control | Pass | 31,205 | 25,416 |
| Published cheap-first cascade | Pass | 4,204 | 3,625 |

The cascade and cheap row share one physical call and artifact; they are not
independent observations. Total new spend was 35,409 microUSD ($0.035409), with
two physical calls and four distinct native executions. The model-cost saving
against this strong control was 86.5% actual and 85.7% cache-normalized. Normalized
cost prices recorded tokens without cache discounts or write premiums; it is
not another invoice or a cold-cache experiment. Neither column includes local
test execution cost.

Cheap inference took 19.882 seconds versus 9.681 for the strong control. The
measured policy intervals including public verification were 31.225 and 31.124
seconds, respectively. Their fixed order and shared warm workspace do not
establish matched end-to-end latency; final grading was outside those intervals.
There is no demonstrated latency improvement.

This is a cost-saving routing observation on one selected source task. It adds
no evidence that collaboration improves correctness beyond the cheap worker.
Do not enable mandatory review or change a serving default from this result.
Keep failures and all paid calls in subsequent comparisons, preserve the
cheap-only control, and require new independent source tasks before a broader
quality or cost claim.

Result: `f01a9b6f7193059b751041c50845265456aa20d4f45f3a14d8a4f1df78f7e666`.
The stored-result audit passed without additional model calls or native runs.
Raw prompts, completions and local receipts remain private.
