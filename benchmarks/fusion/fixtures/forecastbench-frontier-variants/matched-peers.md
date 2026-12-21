# Does a second frontier family help at the same nominal effort?

On December 6 the registered Claude strategy assigned zero weight to both peers. It reproduced the direct Claude forecast on all 55 seven-day market questions. In the earlier forward test it gave GPT half the weight, spent 55 additional logical forecasts, and slightly increased mean squared probability error. The primary criterion for a cross-family gain failed.

Both arms start with the same medium-effort forecast. The challengers are either the same family's low-effort forecast or the other family's low-effort forecast. These are distinct published configurations of GPT‑6.1 Sol and Claude Opus 5.5, each with web search. We matched the challengers' nominal effort. Provider token usage and dollar prices for these archived runs are unknown.

| Claude medium as anchor | November Brier, 55 series | December Brier, 55 series |
| --- | ---: | ---: |
| Direct | 0.249631 | 0.251002 |
| Fitted same-family peer | 0.249631 | 0.251002 |
| Fitted GPT peer | 0.249756 | 0.251002 |
| Fixed equal mix with Claude low | 0.250899 | 0.250609 |
| Fixed equal mix with GPT low | 0.249756 | 0.250233 |
| GPT low alone | 0.249999 | 0.249509 |

A constant 50% forecast scores 0.250000 for binary events. A December-only comparison favors the fixed equal mix over direct Claude, yet the GPT low singleton scores better still. For a medium-effort GPT anchor, fitting assigned zero weight to the Claude peer at both origins. An additional GPT low forecast received 50% weight on December and worsened Brier from 0.248985 to 0.249233.

For each anchor and challenger, fit a single peer weight from 0% through 50% in 5-point increments. Choose the lowest weight tied for best calibration Brier. Fit the November rule on October's then-published labels; fit December's on November's. Use the seven-day yfinance horizon and all nonimputed rows shared by the four configurations. October supplied 48 usable rows from 50 eligible; one outcome was unresolved and one row lacked a nonimputed forecast. November and December each supplied 55 of 55. Each held group shares one date. Scores measure forecast error, with smaller values better.

Run from this directory with the existing [pinned cache](base-rates.md). The output also gives paired changes, call counts, solo low-effort controls, and item-weighted forward scores.

```sh
python3 -B matched_peers.py "$FORECASTBENCH_CACHE"
python3 -B -m unittest discover
```

[Machine-readable results](matched-peers-results.json) · [ForecastBench data release](https://forecastbench.org/datasets/)
