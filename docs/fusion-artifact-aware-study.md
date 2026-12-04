# Native Fusion: artifact-aware repair study

Two fresh confirmation draws passed all **60/60 task runs per policy**, with
**47.71% lower model cost and 5.93% higher mean workflow time** than
cheap → strong → strong. Both repeats separately and the pooled result passed
the predeclared confirmation gate, with zero false accepts or paired task
regressions. This confirms a development result on 30 exposed historical
tasks; it does not qualify production or establish a causal advantage over
fixed cheap-repair routing.

| Confirmation policy, up to three calls | Final passes | False accepts | Model cost USD | Mean workflow seconds |
| --- | ---: | ---: | ---: | ---: |
| Artifact-aware | 60/60 | 0 | 0.110967 | 12.390 |
| Cheap → strong → strong | 60/60 | 0 | 0.212198 | 11.696 |
| Strong → strong → strong | 60/60 | 0 | 0.420062 | 8.765 |

## Initial development draw

The preceding single draw passed 30/30 in every arm. The candidate cost
$0.061367 versus $0.101357 for the baseline and $0.211889 for strong-only.
Mean workflow times were 13.203, 11.579 and 8.428 seconds, respectively:
39.45% lower cost and 14.02% higher time versus the baseline. The initial
point gate passed. Sections below describe that initial draw unless labeled
confirmation.

## Policy and motivation

The [fixed cheap-repair study](fusion-native-cheap-repair-study.md) previously
scored 29/30 versus 30/30 for its controls. Its failed candidate began with no
usable draft. That observation informed this policy before the new run:

- Generate a cheap draft and stop if the public verifier passes.
- If a usable draft fails, try one cheap repair, then one strong repair.
- If the draft is missing or rejected during syntax admission, use strong
  recovery with one further strong repair available.

The initial call is issued and charged once. Only its public artifact receipt
selects the second model. Unknown or incomplete verification stops execution;
it does not authorize a retry. Every arm has the same three-call ceiling.
Reservations cover the more expensive of both possible second calls.

The candidate used one call on 21 tasks, two on six and three on three. Only
one candidate began without an admitted artifact: the historical
`balanced-match` task at `a508f2cb510d0848684caba628355852384d85be`. It passed after
one strong fallback. The previous `process-warning` failure passed this time,
but began with a usable draft. This does not prove that changing the missing-
draft branch fixed that earlier failure. A contemporaneous fixed cheap-repair
arm was not included, so its causal comparison remains untested.

## Method and qualification

All 30 tasks from the earlier native comparison were retained, across 14
repositories. These are exposed historical development tasks, not new holdouts.
One fresh draw per task and arm produced 90 workflows and 113 model calls.
Three fixed ten-task groups rotated arm order. Models were
`openai/gpt-6-luna` and `openai/gpt-6.1-terra`, with low reasoning and respective
4,096/8,192 output-token limits. Repairs received the latest failed artifact
and bounded public feedback. Hidden grading began only after all inference
finished; hidden outcomes did not affect model selection.

Because the verifier implementation had changed since the previous study,
all 120 parent/reference public/full checks were rerun before paid inference.
All matched the required verdicts and exact native counts. Tests used the
existing isolated, network-disabled runtime; no new downloads or compute
resources were acquired. The three completed batches passed receipt audits.

Costs use returned token usage and the frozen pricing schedule, rounding each
call upward to whole microdollars. They are usage estimates, not invoices.
Workflow time includes request setup, inference, accounting, syntax admission,
public verification and cleanup. It excludes initial runtime qualification
and deferred full grading; it is not service latency.

## Batch variation and limits

| Fixed group | Candidate cost USD | Baseline cost USD | Candidate seconds | Baseline seconds |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0.017875 | 0.025361 | 11.842 | 10.927 |
| 2 | 0.017174 | 0.042863 | 12.678 | 12.526 |
| 3 | 0.026318 | 0.033133 | 15.087 | 11.283 |

The third group is about 33.71% slower than its baseline and fails the latency
threshold on its own. The frozen gate applies to the complete paired cohort:
no task regression against either control, zero false accepts, at least 20%
lower cost and no more than 20% higher mean time than the baseline. All overall
conditions passed. Group variation and one stochastic draw limit confidence;
30 successful historical tasks do not establish general quality equivalence.

The [machine-readable evidence](fusion-artifact-aware-study.json) includes
all paired outcomes, call usage and charges, group summaries, frozen tariffs
and private protocol/result digests. Raw prompts, outputs and private harness
sources are omitted. This supports arithmetic verification, not independent
end-to-end reproduction. Prior exposure and failure-informed policy selection
remain material limitations. This campaign's allocated source pool is exhausted; repeats must not be
presented as independent tasks.

## Confirmation: two fresh draws on the complete cohort

The confirmation retained all 30 tasks, models, public verifiers and policy
rules. Six fixed five-task groups rotated arm order, each with two repeats:
180 workflows and 218 model calls. Every inference completed before hidden
grading. Exact source hashes and fixture bytes matched the preceding
120-check qualification, so it was reused. All six receipt audits passed.

| Confirmation repeat | Candidate / baseline passes | Candidate / baseline cost USD | Cost saving | Mean time change | Gate |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 30/30 / 30/30 | 0.071793 / 0.095338 | 24.70% | +13.91% | Pass |
| 2 | 30/30 / 30/30 | 0.039174 / 0.116860 | 66.48% | −2.26% | Pass |
| Pooled | 60/60 / 60/60 | 0.110967 / 0.212198 | 47.71% | +5.93% | Pass |

Strong-only also passed every task in both repeats. The frozen gate requires
both repeats independently **and** their pooled result to have zero candidate
false accepts, no paired task regression against either control, at least
20% lower cost and no more than 20% higher mean workflow time than baseline.
Every condition passed. Repeats reuse the same tasks; they do not expand the
independent task count. No fixed cheap-repair arm or new holdout was added.

| Fixed confirmation group | Candidate / baseline cost USD | Candidate / baseline mean seconds |
| --- | ---: | ---: |
| 1 | 0.010418 / 0.005096 | 10.403 / 9.013 |
| 2 | 0.012112 / 0.014045 | 13.114 / 11.160 |
| 3 | 0.030937 / 0.029368 | 13.126 / 10.735 |
| 4 | 0.025692 / 0.025191 | 12.429 / 11.518 |
| 5 | 0.016205 / 0.088152 | 11.118 / 14.268 |
| 6 | 0.015603 / 0.050346 | 14.148 / 13.484 |

All groups are retained. Groups 1, 3 and 4 cost more than their baseline;
group 3 also exceeds the 20% latency threshold. The gate was defined for each
complete repeat and the pooled cohort, not individual five-task groups.
The large variation rules out treating the pooled saving as a universal rate.

The JSON retains the initial draw at the top level and adds a separately
labeled `confirmation` object with all 180 paired outcomes, both repeats,
six group summaries, 218 call charges and private receipt digests. It omits
raw prompts, outputs and private harness sources; arithmetic can be checked,
but it is not an independent end-to-end reproduction bundle.

## Accounting and decision

The initial run cost $0.374613. Confirmation cost **$0.743227**, bringing
settled campaign model spending to **$336.828177 of $400**, with
**$63.171823** remaining and zero outstanding reservations. The confirmation
$60.193628 maximum reservation was a bound, not a charge. Costs remain frozen-
rate usage estimates rather than invoices.

Retain the artifact-aware policy as a confirmed development candidate.
Production routing stays unchanged. The observed gain is against the
cheap → strong → strong control on this historical cohort; causal superiority
over fixed cheap-repair routing and generalization remain untested. This
report changes no serving default, deployment or provider configuration.
