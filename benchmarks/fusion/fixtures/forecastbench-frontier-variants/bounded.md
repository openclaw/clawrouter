# Bounded median with a third December forecaster

For 83 December 6 seven-day forecasts, the full panel used 249 system forecasts and scored **0.11998 Brier loss**. Allowing at most one probability point of movement from the full panel used **242 forecasts**, scoring **0.12001**. The largest observed movement was half a probability point. Lower Brier loss is better.

| Maximum probability change | System forecasts | Changed estimates | Largest observed change | Brier loss |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 249 | 0 | 0 | 0.11998 |
| 0.01 (primary) | 242 | 7 | 0.005 | 0.12001 |
| 0.025 | 207 | 42 | 0.025 | 0.11869 |
| 0.05 | 183 | 66 | 0.045 | 0.12020 |

GPT‑6.1 Sol medium and Claude Opus 5.5 medium provide the first two probabilities. Gemini 4 Neon high is requested only if their midpoint falls outside the permitted distance from either endpoint. At 0.025, the replay saved 42 requests and beat the strongest individual model's 0.11960 loss. The observed historical rates used zero new model forecasts and scored **0.10374**. The relative ranking changes with the tolerance. The tested guarantee concerns deviation from the full panel's prediction.

| Comparator | System forecasts | Brier loss |
| --- | ---: | ---: |
| GPT‑6.1 Sol medium | 83 | 0.11960 |
| Claude Opus 5.5 medium | 83 | 0.13136 |
| Gemini 4 Neon high | 83 | 0.13491 |
| Prior retail and flight event rates | 0 | 0.10374 |

## Cohort and accounting

The roster uses the published December mixed-effort configurations. All three match on origin, item, source, seven-day horizon and independently resolved binary outcome. All 57 retail and 26 flight questions had original, non-imputed forecasts from every system. The historical rates use 157 earlier observations whose outcomes are verified against pre-holdout snapshots. The prior December study exposed the first two systems and ground truth; the tolerances and the Neon roster were specified before reviewing Neon's forecasts. [Prior two-system comparison and historical-rate construction](base-rates.md) · [Organizer's releases](https://forecastbench.org/datasets/)

The replay sends scalar completions to the same bounded reader used by the chart helper. It verifies the movement of every estimate at every tolerance, counts calls, and reports separate results for flights and retail. Published system submissions can include web search and several internal model calls. No live tokens, latency or prices were measured.

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/forecastbench-frontier-variants
python3 -B "$fixture/bounded_inputs.py" "$FORECASTBENCH_CACHE" --fetch | node "$fixture/bounded.mjs"
```
