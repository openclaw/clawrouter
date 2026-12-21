# Combining numeric chart answers

On 81 released scalar estimates, the median of three separately generated answers beat the strongest individual reader in each of two large-model pools. Neither pool beat its strongest reader on the reserved last 17 questions. This is an opt-in method for numeric questions with a known, common unit.

| Model pool and split | Best fixed reader | Two-reader midpoint | Three-reader median | Three-reader mean |
| --- | ---: | ---: | ---: | ---: |
| GPT-4o, Gemini 1.5 Pro, Claude 3.5 Sonnet · all 81 | Gemini 77.20% | 78.50% | **79.54%** | 81.96% |
| Same pool · reserved 17 | Gemini 83.20% | 79.76% | **80.00%** | 81.40% |
| Qwen2-VL 72B, InternVL2-Llama3 76B, LLaVA-OneVision 72B · all 81 | Qwen 77.35% | 69.78% | **79.41%** | 75.99% |
| Same pool · reserved 17 | InternVL 83.21% | 80.27% | **81.77%** | 79.29% |

Scores are means of MEGA-Bench's fractional credit, on a 0–100 scale. The first two models listed form the pair. With three valid answers, the median is the middle value. If the first two agree exactly in numeric value, a third cannot change the result. This saved eight calls per pool across all 81 questions (235 versus 243). The one-reader baseline makes 81 calls. A malformed answer abstains. The median of two valid values is their midpoint, one valid value stands alone, and zero valid answers receive zero credit.

The API-family median improved 28 answers and worsened 22 relative to fixed Gemini. The open-model median improved 19 and worsened 15 relative to fixed Qwen. Equal weighting of the five tasks gives the API median 79.87% and fixed Gemini 77.51%, and the open median 79.36% and fixed Qwen 77.21%. The open panel gains most on household electricity and transformer-load forecasts. The API panel does worse than Gemini on transformer load, while a simple mean wins on traffic. The two panels use the same questions. Repeated samples from a single model at equal cost and results on fresh questions remain unmeasured.

## Method

The five tasks ask for one numeric result on exchange rates, average humidity, transformer load, household electricity or traffic. The panel sees only the three answer texts. Task IDs, filenames, target values and grades play no role in the combination. The parser accepts a single finite decimal number or a number following an explicit `Answer:` marker. Five released answers abstained (one Gemini and four LLaVA). The replay checks every singleton score against the release before emitting results, including those abstentions. On scalar inputs, the source normalized RMSE reduces to `max(0, 1 - abs(prediction - target) / 0.1)`. All 486 individual grades were reproduced within 1e-12. [Scoring implementation](https://github.com/TIGER-AI-Lab/MEGA-Bench/blob/90189587ec38576002bb3202c56975523b9df25c/megabench/metrics/scoring/mse.py) · [Model releases](https://github.com/TIGER-AI-Lab/MEGA-Bench/tree/90189587ec38576002bb3202c56975523b9df25c/megabench/results/paper_results_converted)

The primary median, mean sensitivity check, model order and task set were specified before scoring each pool's fused answers. The scalar experiment followed inspection of the routing results on these same questions. The reserved tail reuses the ordered split from that study. Both selectors are training-free. The test uses published answers to the original benchmark prompts. It exercises the helper's call decisions and output parsing. New prompts, model versions, latency and live prices need separate measurement.

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/mega-chart-transfer
python3 -B "$fixture/numeric_inputs.py" "$MEGA_CACHE" --fetch | node "$fixture/numeric.mjs"
```

The report retains per-task, full-sample and reserved-tail metrics, all singleton baselines, paired positive/negative changes and the number of requests. Omit `--fetch` to replay entirely from an existing cache.
