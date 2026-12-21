# Does adding observed base rates help two frontier forecasters?

On 83 December 6 forecasts, historical retail and flight event rates scored **0.10374 Brier loss**. GPT‑6.1 Sol medium scored **0.11960**, Claude Opus 5.5 medium **0.13136**, and their mean **0.12376**. Lower is better. On the preceding November calibration origin, the rates alone lost to GPT, **0.13429 vs 0.12650**. The three-signal fit therefore put all its weight on GPT. It tied that singleton on December and missed the improvement available from the historical baseline.

| December seven-day forecasts | Items | Actual yes | Historical rate | GPT medium | Claude medium | Two-model mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 83 | 12 | **0.10374** | 0.11960 | 0.13136 | 0.12376 |
| Retail price movements | 57 | 2 | **0.03964** | 0.05578 | 0.07480 | 0.06296 |
| Flight delay changes | 26 | 10 | **0.24427** | 0.25953 | 0.25535 | 0.25707 |
| New item IDs | 43 | 8 | **0.11784** | 0.13578 | 0.14776 | 0.13994 |

## What the forecaster could know

The evaluator uses the same published medium-effort, web-search-enabled settings at all three forecast origins. The December archive had overlapping releases for these two systems. No model was substituted. Questions come from the organizer's retail and flight series with a seven-day resolution. Each historical rate is `(yes + 1) / (count + 2)` within its stratum.

1. At the November 22 origin, the base rates derive from 74 resolved October 25 questions. The October calibration targets match the organizer's November 17 resolution release.
2. The fitter uses the 83 resolved November cases to minimize Brier loss on a 5-percentage-point weight grid for GPT, Claude and the observed rate. It fits restricted GPT-plus-rate, Claude-plus-rate and models-only controls on the same examples. Tied losses within 1e-12 prefer fewer models with positive weights and then the higher GPT weight.
3. Before the December 6 origin the rates update using both prior cohorts. All November labels are checked against a December 5 release. The final weights stay frozen. Rates were 0.11111 for retail and 0.47170 for flights. Of the 83 December items, 40 repeated an item ID from the earlier origins. Forecasts are read from the later immutable organizer archive carrying the original submission dates. [December 5 resolution snapshot](https://github.com/forecastingresearch/forecastbench-datasets/blob/d38e4886351dce8ec8368889964e18426b21a231/datasets/resolution_sets/2026-11-22_resolution_set.json)

The one-family calibration control also selected GPT alone. The independently fitted Claude-plus-rate arm used 85% Claude and 15% historical rate, earning 0.12545 on December. The rate-only arm uses zero new model forecasts. The quality ordering changed between origins, and correlated items within one held date limit generalization.

## Reproduce

Use Python 3.11 or newer and the same release cache as the [frontier panel comparison](README.md). Only missing source files are downloaded.

```sh
fixture=benchmarks/fusion/fixtures/forecastbench-frontier-variants
python3 -B "$fixture/base_rates.py" "$FORECASTBENCH_CACHE" --fetch
python3 -B -m unittest discover -s "$fixture"
```

The JSON report includes model settings, inclusion counts, calibration losses, fitted weights, historical rates and held scores for all arms. Omit `--fetch` for offline replay.
