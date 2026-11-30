# Paired native Fusion feedback studies

Compact feedback recovered one saved content-type repair in both fresh repeats. Across all 13 retained transitions, it passed **22/26 repairs versus 20/26** for legacy feedback, with zero paired regressions or false accepts. The two recoveries are repeats of one transition, not two independent tasks. Compact feedback cost **19.33% more** and took **3.81% longer** on average.

Keep the [feedback compactor](../scripts/fusion-failure-feedback.mjs) opt-in. This is a small, exposed-task mechanism result; it does not qualify a production routing policy or establish a general improvement.

## Compact feedback versus legacy feedback

| Arm | Full passes | Public false accepts | Model cost USD | Mean repair seconds |
| --- | ---: | ---: | ---: | ---: |
| Legacy | 20/26 | 0 | 0.220017 | 13.852 |
| Compact | 22/26 | 0 | 0.262537 | 14.379 |

The complete initial and confirmation cohorts contain 61 saved repair transitions. The 48 that fit the legacy feedback budget retain byte-identical feedback and were excluded before inference. All 13 oversized transitions, drawn from six historical tasks, entered this screen. Each arm received two fresh draws per transition, with arm order alternated deterministically. These are 52 one-call repairs: 24 calls to `openai/gpt-6-luna` and 28 to `openai/gpt-6.1-terra`.

The legacy formatter can lose its structured diagnostics when source files occupy its 12,000-byte budget. The compact formatter first drops oversized prior source files, preserving public diagnostics. Original task input, saved draft, next-stage model, reasoning effort, output limit and native verifier stay fixed; only the final feedback message differs. Small and strong calls retain low reasoning and their respective 4,096/8,192 output-token limits. All inference and public checks finished before hidden grading. No retries or task substitutions were allowed.

| Repeat | Legacy / compact full passes | Recoveries / regressions | Legacy / compact cost USD | Legacy / compact mean seconds |
| --- | ---: | ---: | ---: | ---: |
| 1 | 10/13 / 11/13 | 1 / 0 | 0.110372 / 0.131778 | 14.156 / 14.629 |
| 2 | 10/13 / 11/13 | 1 / 0 | 0.109645 / 0.130759 | 13.548 / 14.129 |

Both recoveries are the same saved `content-type-3bd7cfe2bf1e` transition from the initial artifact-aware cohort. The other twelve transitions showed no paired acceptance change. All outcomes remain in the [machine-readable evidence](fusion-feedback-pair-study.json), including common failures and every call charge. The prospective acceptance guard was no paired regression and no candidate false acceptance; both repeats and pooled results satisfied that guard. This guard is not a statistical superiority test.

## Decoder diagnostic versus legacy feedback

The second screen used all two first-cheap missing-artifact failures with a retained `source_anchor_not_unique` decoder diagnostic from the [fixed-control study](fusion-fixed-repair-study.md). Each received two draws per arm, using the same original input, cheap model, reasoning effort and output cap. The only change was a bounded explicit decoder error appended to the final repair feedback. All eight calls finished before public checks, and all public checks finished before hidden grading.

| Arm | Full passes | Public false accepts | Model cost USD | Mean repair seconds |
| --- | ---: | ---: | ---: | ---: |
| Legacy | 2/4 | 0 | 0.003135 | 12.061 |
| Decoder diagnostic | 2/4 | 0 | 0.003279 | 14.091 |

Both repeats passed 1/2 repairs per arm. There were zero paired recoveries and regressions. The diagnostic arm cost 4.59% more and took 16.83% longer on average. This tiny test supplies no quality, cost or latency gain; do not adopt this path from these results. Preserving decoder errors remains an opt-in experimental capability.

The diagnostic screen counts API elapsed time plus public verification; the compact screen also includes request setup and accounting. Compare timing only within each screen. These are overlapping historical tasks, not eight independent tasks or a new holdout panel.

## Accounting and limits

The compact-feedback screen cost **$0.482554** and the decoder screen cost **$0.006414**, using returned token usage and frozen tariffs, rounded upward per call to whole microdollars. These are usage estimates, not provider invoices. Repair time includes inference, accounting and public checking; it excludes prior draft generation, initial qualification and deferred full grading. It is not whole-workflow or service latency.

Campaign settlement is **$337.987546 of $400**, leaving **$62.012454** with no outstanding model reservation. Reservations are bounds, not additional charges.

All inputs are repeatedly exposed historical tasks. Fresh draws do not create fresh tasks, and the two recoveries do not establish independent replication across task families. There is no cost or latency gain. No production defaults or deployments change.

The evidence records frozen protocol, result and audit digests, all paired outcomes, per-call token usage, tariffs and timing. Private paths, raw prompts, completions and private harness sources are omitted. It supports arithmetic verification, not independent end-to-end reproduction.
