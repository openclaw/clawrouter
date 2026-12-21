# Forecast decisions at a probability cutoff

GPT-6.1 Sol, Claude Opus 5.5 and Gemini 4 Argon each produced a numeric probability. For an application that takes a binary decision at 0.5, the median votes yes if at least two of the three probabilities reach the cutoff. GPT and Claude decide first. Their agreement makes the Gemini forecast unnecessary for that decision.

| Seven-day origin | Items | Actual positives | Always read all three | Stop on exact numeric agreement | Stop on decision agreement | Panel correct | Best single | Always predict no |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| October 25 | 74 | 17 | 222 | 219 | **152** | 57 | 58 (Gemini) | 57 |
| November 22 | 83 | 18 | 249 | 248 | **175** | 66 | 66 (Gemini) | 65 |

Both rows reproduced every unconditional median decision. October's panel predicted no on every item, missing all 17 positives. In November it caught four of 18 positives with three false alarms. The call saving is exact for this decision. A single Gemini forecast matched or exceeded the panel's accuracy on both dates. Retain the original probabilities when the application needs a probability or a Brier score. [Underlying probabilities, resolution snapshots and Brier comparisons](README.md)

## Does reader order transfer?

October's three pairs agreed on 70/74 (GPT and Claude), 69/74 (GPT and Gemini) and 73/74 (Claude and Gemini). Choosing Claude and Gemini to go first from October's agreement counts alone used **176** published forecasts for the same 83 November decisions, one more than the fixed order. Equal agreement counts favor the original order. The pair selector sees only historical probabilities.

## Reproduce

Use Node 24, Python 3.11 or newer and the release cache from the frontier comparison. The join checks exact high-effort settings, non-imputed forecasts and official outcomes. Only seven-day retail price and flight delay questions are included. One October question lacked a resolution; all 83 eligible November questions were retained.

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/forecastbench-frontier-variants
python3 -B "$fixture/threshold_inputs.py" "$FORECASTBENCH_CACHE" --fetch | node "$fixture/threshold.mjs"
```

The transport returns each selected archived probability as a scalar completion to the [threshold reader](../../../../docs/fusion-chart-reader.md). Counts represent the number of published system forecasts requested in replay. The original forecasting systems used web search and may have made multiple underlying calls. Live latency, dollar spend and the effect of new prompts remain unmeasured. Overall and per-stratum reports cover the same items.
