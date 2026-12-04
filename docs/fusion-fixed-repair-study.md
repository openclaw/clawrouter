# Native Fusion: fixed cheap-repair control

Artifact-aware routing passed all **60/60 task runs**, but cost **17.39% more** than fixed cheap → cheap → strong. Its mean workflow time was **2.69% lower**. All three policies passed every task, with zero false accepts. The adaptive candidate failed the predeclared gain gate in both repeats and pooled; these results do not support an adaptive advantage over fixed cheap repair.

| Policy, up to three calls | Final passes | False accepts | Model cost USD | Mean workflow seconds |
| --- | ---: | ---: | ---: | ---: |
| Artifact-aware | 60/60 | 0 | 0.131990 | 11.722 |
| Cheap → cheap → strong | 60/60 | 0 | 0.112441 | 12.046 |
| Strong → strong → strong | 60/60 | 0 | 0.425970 | 8.225 |

## Why this control matters

The [preceding artifact-aware study](fusion-artifact-aware-study.md) showed lower cost than cheap → strong → strong. That result did not separate the benefit of cheap repair from the benefit of choosing recovery based on artifact availability. This study adds a contemporaneous fixed cheap-repair control while keeping the candidate and strong control unchanged.

The fixed control retries the cheap model even when its first draft is missing. The adaptive candidate instead uses strong recovery after a missing, syntax-rejected or source-rejected artifact. Every arm stops on a public pass and has a three-call ceiling. Hidden outcomes never choose a model.

## Method

All 30 exposed historical tasks across 14 repositories were retained. Two fresh draws per task and arm produced 180 workflows and 222 model calls. Six fixed five-task groups rotated arm order. Repeated draws do not add independent tasks.

Models were `openai/gpt-6-luna` and `openai/gpt-6.1-terra`, with low reasoning and respective 4,096/8,192 output-token limits. All arms used the same previously qualified inline syntax/public verifier, pinned source and fixture bytes, and existing isolated network-disabled native runtime. The prior 120 parent/reference checks and 113 paired verifier checks were reused without changing their inputs. No new model download or compute resource was acquired.

All inference finished before hidden grading. Six receipt audits passed. Costs use returned token usage and frozen tariffs, rounded upward per call to whole microdollars; these are usage estimates, not invoices. Workflow time includes inference and public checking but excludes initial qualification and deferred full grading. It is not service latency.

## Complete repeats and groups

| Repeat | Adaptive / fixed passes | Adaptive / fixed cost USD | Adaptive cost change | Mean time change | Gate |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 30/30 / 30/30 | 0.072891 / 0.053590 | +36.02% | +2.51% | Fail |
| 2 | 30/30 / 30/30 | 0.059099 / 0.058851 | +0.42% | -7.63% | Fail |

The frozen gate requires both complete repeats separately and pooled to have zero candidate false accepts, no paired task regression against either control, at least 20% lower cost and at most 20% higher mean time than fixed cheap repair. Quality and latency conditions passed; the cost condition failed in every comparison.

| Fixed group | Adaptive / fixed cost USD | Adaptive / fixed mean seconds |
| --- | ---: | ---: |
| 1 | 0.005018 / 0.005775 | 7.649 / 9.401 |
| 2 | 0.016930 / 0.011672 | 13.140 / 12.008 |
| 3 | 0.031201 / 0.031827 | 12.304 / 12.340 |
| 4 | 0.011007 / 0.015675 | 9.480 / 10.712 |
| 5 | 0.032401 / 0.018360 | 13.169 / 13.294 |
| 6 | 0.035433 / 0.029132 | 14.594 / 14.522 |

Adaptive routing used 81 calls, fixed cheap repair 80, and strong-only 61. The groups and both repeats are retained; none was selected after grading. These stochastic samples do not establish a universal difference or show that a particular missing-artifact branch caused the aggregate result.

## Decision, accounting and limits

Prefer fixed cheap → cheap → strong as the next development baseline for this cohort. Keep artifact-aware routing experimental. The earlier saving against an early-strong baseline remains valid for that comparison, but does not establish superiority over this cheaper control. No production defaults change.

This study cost **$0.670401**. Campaign settlement is **$337.498578 of $400**, leaving **$62.501422** with no outstanding model reservation. The maximum reservation was a bound, not an additional charge.

These are 30 repeatedly exposed historical tasks from an exhausted allocated source pool. They cannot qualify general production routing, demonstrate new holdout performance, or establish learned multi-model collaboration. A cheaper policy matching this cohort does not prove general quality equivalence.

The [machine-readable evidence](fusion-fixed-repair-study.json) retains all 180 paired outcomes, 222 call charges and token counts, both repeats, six groups, frozen tariffs and private receipt digests. Raw prompts, completions, private paths and harness sources are omitted. It supports arithmetic checks, not independent end-to-end reproduction.
