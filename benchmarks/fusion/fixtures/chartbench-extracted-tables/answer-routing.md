# Can the frontier answers identify when to ask a third reader?

GPT-4o and Qwen2.5-VL-72B-Instruct both answer the chart question. Does knowing who said yes and who said no tell us which reader to trust, or when to call the table-assisted vision model? On the 1,680 binary ChartBench questions, a selector trained on other chart families made 88 tiebreak calls instead of 354. It lost 17 correct answers against always breaking disagreements and 21 against asking Qwen alone. Fixed Qwen did better in every duplicate-handling condition.

| GPT release records | Questions | Qwen alone | Always break disagreements with table | Choose a frontier answer | Also allow the table reader | Table reader calls, conditional / always |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First occurrence | 1,680 | **1,340** | 1,336 | 1,325 | 1,319 | 88 / 354 |
| Last occurrence | 1,680 | **1,340** | 1,335 | 1,324 | 1,318 | 93 / 354 |
| Drop repeated GPT IDs | 1,152 | 935 | **941** | 915 | 916 | 102 / 238 |

On first occurrences, the conditional table route rescued 33 of Qwen's misses and introduced 54 errors. Its paired 95% image-bootstrap interval was −2.20 to −0.36 percentage points versus Qwen. All 21 net errors against Qwen arose in the 268 cases where Qwen said no and GPT said yes. Qwen got 133 of those right, and the conditional rule got 112. The 88 tiebreaks used tables from 43 images. The selector still needed both large models on **every** question, since their answers are its input. These are replayed counts, with no observed provider bills or latency. The third reader sees the question, original chart and DePlot table when called.

## Selection and controls

We specified this exploratory test after the [question-only routing analysis](question-routing.md). Holding out one entire chart family at a time, we count correct choices for each ordered pair of GPT and Qwen responses on other families. Exclude any calibration image present in the held family. Each response is an explicit leading yes, no, or a missing answer under the [release replay](README.md). Keep agreement. Otherwise choose the policy with the most calibration hits for that response pair, adding five hits to Qwen and breaking ties in Qwen, GPT, then panel order. An unseen disagreement returns Qwen. The third model's answer, chart family, target, wording and paired question are hidden from the selector at prediction time. Fixed models and voting use the same eligible records. Replacing the table-assisted reader with the image-only reader gave the same accuracy as choosing a frontier answer in all three conditions.

This tests a small part of response-conditioned routing. The published JiSi system uses query and response representations, a calibration support set and an adaptive choice of aggregator. Its nine-benchmark results come from a different model pool and a richer router. [JiSi paper](https://arxiv.org/html/2601.01330)

Run with the same five cached JSONL files as the fixed-model benchmark. The script uses the Python standard library and makes no inference requests.

```sh
python3 -B answer_routing.py /path/to/chartbench-cache
python3 -B -m unittest test_answer_routing
```
