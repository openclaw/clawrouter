# Can a second frontier forecast beat the better calibrated single model?

On the 52 resolved December FRED series, the equal-weight pool of GPT‑6.1 Sol and Claude Opus 5.5 beat GPT and the historical event rate. Claude alone scored better than the pool on 35 series, worse on 13, with four ties. Lower Brier scores indicate more accurate probabilities.

| December 6 strategy | Brier | Logical forecasts |
| --- | ---: | ---: |
| Claude, calibrated | 0.16703 | 52 |
| GPT and Claude, calibrated equal pool | 0.21021 | 104 |
| Historical event rate | 0.25370 | 0 |
| GPT, calibrated | 0.26069 | 52 |

**Why the control matters.** Without calibration, GPT scored 0.29718 and Claude scored 0.16703. Pooling saved 0.02190 Brier relative to their average individual loss. For squared loss this saving is exactly the mean squared difference between their probabilities divided by four. It fell short of the 0.06508 improvement needed to beat Claude. On the 25 series absent from the two earlier scored panels, the pool scored 0.19966 and Claude 0.15490. The registered primary criterion required the pool to beat both calibrated models and the historical rate.

**Chronology.** Use the same medium-effort web-search configurations, the seven-day horizon, nonimputed forecasts and a common official resolution per series. The October 25 snapshot supplied 46 published outcomes for the smoothed event rate. November 22 supplied 53 for calibrating each of the three strategies with its own weight in increments of 0.05. GPT kept 35% of its forecast, Claude and the pool both kept 100%. Update the base rate once using both histories. Use the as-of outcomes when calibrating, including any labels revised afterward. The December origin supplied 53 eligible questions and 52 resolved outcomes. Raw probabilities come from the pinned retrospective archive. A logical forecast is a model–question pair; provider billing and independent-generation logs are unavailable. Series on the same date can move together.

Run from this directory with the existing release cache. The report includes paired wins and losses, every raw baseline and the unseen-series subset. The existing base-rate fixture documents the archive generation, upstream sources and historical snapshot revisions.

```sh
python3 -B fred_calibration.py "$FORECASTBENCH_CACHE"
python3 -B -m unittest discover
```

[Machine-readable results](fred-calibration-results.json) · [Pinned earlier snapshots and source setup](base-rates.md) · [ForecastBench datasets](https://forecastbench.org/datasets/)
