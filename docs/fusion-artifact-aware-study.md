# Native Fusion: artifact-aware repair study

An artifact-aware retry policy passed all 30 historical tasks, matching both
controls, with **39.45% lower model cost and 14.02% higher mean workflow
time** than cheap → strong → strong. Zero public passes failed final grading.
The result passes the frozen overall development gate. It does not qualify
production or establish that adaptive routing caused the gain.

| Policy, up to three calls | Final passes | False accepts | Model cost USD | Mean workflow seconds |
| --- | ---: | ---: | ---: | ---: |
| Artifact-aware | 30/30 | 0 | 0.061367 | 13.203 |
| Cheap → strong → strong | 30/30 | 0 | 0.101357 | 11.579 |
| Strong → strong → strong | 30/30 | 0 | 0.211889 | 8.428 |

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

## Accounting and decision

The new run cost **$0.374613**, bringing settled campaign model spending to
**$336.084950 of $400**, with **$63.915050** remaining and zero outstanding
reservations. The $30.096814 maximum reservation was a bound, not a charge.

Retain this as a development candidate for further confirmation. Do not
change production routing or claim a learned orchestrator, general benchmark
win, or proven advantage over fixed cheap-repair routing. This report changes
no serving default, deployment or provider configuration.
