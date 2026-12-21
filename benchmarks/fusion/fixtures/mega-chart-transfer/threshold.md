# How many reads does a chart alert need?

When the caller wants to know whether a measurement reaches a threshold, two distinct estimates can already determine the answer. If both are on the same side of the cutoff, their three-reader median will be there for any third value. This includes equality at the cutoff. The numerical value of the median can still change.

| Readers, in call order | Alert calls | Exact-number helper calls | All three calls | Alert accuracy | Best fixed reader |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-4o, Gemini 1.5 Pro, Claude 3.5 Sonnet | 34 | 48 | 51 | 16/17 | 16/17 (GPT and Gemini) |
| Qwen2-VL 72B, InternVL2-Llama3 76B, LLaVA-OneVision 72B | 37 | 51 | 51 | 17/17 | 16/17 (InternVL) |

The alert caller reproduced the full-panel decision on every question in both pools. The API panel made six true-positive, ten true-negative and one false-positive decision. The open panel made six true-positive and eleven true-negative decisions. Always predicting below the cutoff got 11/17 right; each fixed reader used 17 calls. A model abstention counts as unanswered and contributes zero to its correct count.

## Method

The five normalized chart estimation tasks have continuous native grades. This replay evaluates a derived decision that an application might make from those estimates. Each task's cutoff is the median **reference value on the calibration prefix**. Training and evaluation use distinct rows; the split also purges any calibration row sharing a published image path with a held row, across tasks. On this subset there were 64 calibration rows, 17 held rows and zero shared-image exclusions. The cutoffs for exchange rates, humidity, transformer load, household electricity and traffic were 0.4291, 0.723, 0.1975, 0.08061 and 0.0633 respectively.

The last fifth of each task in published query order, rounded up, forms the held cases. Their official reference values determine the ground truth only after fixing the cutoff. The scorer counts actual simulated dispatches through the application helper, compares each decision to the unconditional median, and reports a confusion matrix for every fixed reader. The numeric answers were previously examined on these cases. One extra correct decision among 17 is a small-sample outcome; the exact call-saving rule does not rely on that quality difference. Live latency, prices and prompt effects remain unmeasured. [Pinned answers and scorer](numeric.md)

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/mega-chart-transfer
python3 -B "$fixture/numeric_inputs.py" "$MEGA_CACHE" --fetch | node "$fixture/threshold.mjs"
```
