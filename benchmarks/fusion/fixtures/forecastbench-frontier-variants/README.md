# Do three frontier forecasters beat three settings of the same model?

On 74 resolved seven-day questions about retail prices and airline delays, the mean of the first published configurations of GPT‑6.1 Sol, Claude Opus 5.5 and Gemini 4 Argon scored **0.15451 Brier loss**. Three settings of Gemini averaged **0.15169**. Using high effort for all three families improved the mix to **0.14961**. A single Gemini high-effort run scored **0.14757**. Lower is better.

| October 25 forecast | 7 days · 74 items | 30 days · 74 items |
| --- | ---: | ---: |
| Mean of the three families, variant 01 | 0.15451 | 0.13822 |
| Mean of the three families, all high effort | 0.14961 | 0.13586 |
| Mean with one low, one medium and one high effort, range of six assignments | 0.15227–0.15871 | 0.13675–0.13951 |
| Median of variant 01 across families | 0.15792 | 0.13714 |
| GPT low, medium and high mean | 0.15908 | 0.14353 |
| Claude low, medium and high mean | 0.15619 | 0.13888 |
| Gemini low, medium and high mean | 0.15169 | 0.13651 |
| Best fixed setting among nine | 0.14757 · Gemini high | 0.13693 · Gemini medium |
| Constant 0.5 | 0.25000 | 0.25000 |

All nine configurations used the organizer's zero-shot prompts with freeze values and web search. Ordinal variant 01 means high effort for GPT and Claude and low effort for Gemini. The all-high mix beat the best same-family panel at both horizons and every singleton at 30 days. The six effort-balanced assignments each use one low, one medium and one high setting. The code verifies the labels and also reports the six distinct permutations of variant numbers, whose effort allocations differ. The three settings per family differ in effort. They measure a same-family strategy at equal numbers of published forecasts. The release supplies no matched token budgets, prices or wall times for this replay. A benchmark forecast may involve more than one underlying API or search call.

## Chronological transfer

A second comparison fits the choice of one high-effort reader on the October outcomes targeting November 1. The organizer published those labels by November 6. [November 6 release](https://github.com/forecastingresearch/forecastbench-datasets/blob/4dc13e7affe8df03352afce8906e140b1226c525/datasets/resolution_sets/2026-10-25_resolution_set.json) It freezes that choice before forecasting the eligible November 22 questions. Every calibration label matches a resolution snapshot published November 17, before the holdout origin. The 30-day October outcomes would have been unavailable then and are excluded from training. The system predictions come from a later immutable archive bearing the original forecast dates. [Pre-holdout resolution snapshot](https://github.com/forecastingresearch/forecastbench-datasets/blob/b5e875dbad31cd81b7ec53ceb70e5eb0a465e558/datasets/resolution_sets/2026-10-25_resolution_set.json)

| Seven-day forecast from November 22 | Items | Fixed GPT high | Fixed Claude high | Fixed Gemini high | Mean of three | Calibrated choice by stratum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 83 | 0.11990 | 0.13104 | **0.11565** | 0.12018 | 0.11900 |
| Retail prices | 55 | 0.05528 | 0.07103 | **0.05392** | 0.05762 | 0.05392 |
| Flight delays | 28 | 0.24683 | 0.24891 | **0.23691** | 0.24304 | 0.24683 |
| Previously unseen item IDs | 48 | 0.12579 | 0.13564 | **0.12346** | 0.12651 | 0.12891 |

Global calibration chose Gemini high. Fitting separately by stratum chose Gemini for retail and GPT for flights. The switch cost 0.00334 Brier loss overall. The October origin had 51 retail questions and 23 flight questions with original, resolved forecasts at each horizon. The seven-day target occurred in 17 of 74 cases, and the 30-day target occurred in 13. November added 48 new item IDs and repeated 35. Multiple questions can share a retailer, route or date; these counts describe this sample.

## Reproduce

Use Python 3.11 or newer. The October 25 and November 22 question and resolution sets are pinned by revision and digest. The processed forecast archive is pinned by Google Storage generation and SHA-256. Only the named dated members are read; no inference or archive extraction is required. The origin, source, item ID, direction, horizon, resolved outcome and imputation flag are checked before comparison. One October item lacked an official resolution at each horizon. Every eligible November item had all three original forecasts.

```sh
fixture=benchmarks/fusion/fixtures/forecastbench-frontier-variants
python3 -B "$fixture/replay.py" "$FORECASTBENCH_CACHE" --fetch
python3 -B -m unittest discover -s "$fixture"
```

Omit `--fetch` when reusing the release cache. The output contains the exact system settings, each arm's mean squared probability error, exclusions and stratum-level counts. [Organizer's release index](https://forecastbench.org/datasets/) · [Pinned questions and resolutions](https://github.com/forecastingresearch/forecastbench-datasets/tree/60083a99368ec6ef2217904a40fce58eed38c081/datasets) · [Forecast archive metadata](https://storage.googleapis.com/storage/v1/b/www.forecastbench.org/o/assets%2Fdata%2Fprocessed-forecast-sets%2Fprocessed_forecast_sets.tar.gz?generation=1797757108486374)

[December confirmation with observed base rates](base-rates.md) compares two published medium-effort systems with a zero-call historical baseline on a third forecast origin.

[Threshold decisions and reader order](threshold.md) measures how often two published probabilities already settle the three-reader decision at 0.5, including missed positives and a single-reader baseline.

[Bounded December probabilities](bounded.md) adds Gemini 4 Neon and tests how many system forecasts a declared maximum deviation from the full numeric panel saves.

[Calibrated frontier forecasts on economic series](fred-calibration.md) measures how much combining GPT and Claude adds beyond calibrating either system individually.

[Same-family and cross-family peers on market forecasts](matched-peers.md) compares an additional low-effort forecast from either provider across two forward evaluations.
