# Five-model routing on rewritten enterprise coding requests

The domain router selected GLM-5.1 for documentation and refactoring and DeepSeek V4 Pro for program comprehension. On the primary author split it produced **109 acceptable responses in 148 requests**, two more than using DeepSeek V4 Pro for every request, at **3.26 times** its mean generation cost. Ten requests improved and eight regressed. The stratified bootstrap interval on the accuracy difference spans −4.05 to +6.76 percentage points. Allowing a two-point calibration margin selected the same workers as success-only fitting on all five splits.

| Model or policy | Acceptable / 148 | Mean generation cost (USD) |
| --- | ---: | ---: |
| DeepSeek V4 Flash | 99 | 0.000378 |
| Kimi K2.5 | 95 | 0.006885 |
| Qwen3 Coder | 79 | 0.002199 |
| GLM-5.1 | 100 | 0.010295 |
| DeepSeek V4 Pro | 107 | 0.001964 |
| Domain router | 109 | 0.006411 |
| Claude Opus 4.8 reference | 148 by construction | 0.062585 |

**What buys the extra two accepts?** The observed additional generation spend over fixed DeepSeek V4 Pro was $0.658 across 148 requests. A domain-blind mixture fit only on training data projects 103.10 accepts at 0.006605 per held-out request. A retrospective mixture of the five candidates at exactly the router’s spend projects 103.26. Allowing it to spend *less* gives the stronger fixed DeepSeek V4 Pro baseline at 107. If the Opus reference is eligible, spending the same amount on roughly 92.7% DeepSeek V4 Pro and 7.3% reference projects 110.01 accepts. That last mixture uses held-out costs and grades, and the benchmark automatically accepts its reference. It is a diagnostic ceiling for domain-blind policies under this scoring convention. An actual fit that includes Opus in the pool sends every request to Opus for all five splits. [Source dataset and grading convention](https://huggingface.co/datasets/SangforAI/CodeRouteBench/tree/2f7e5b5acafcbf0a78e7c5e75459844eaa723e81)

| Published split seed | Held-out requests | Routed accepts | Best fixed candidate | Its accepts |
| --- | ---: | ---: | --- | ---: |
| 137 (primary) | 148 | 109 | DeepSeek V4 Pro | 107 |
| 419 | 154 | 118 | DeepSeek V4 Pro | 117 |
| 727 | 153 | 114 | DeepSeek V4 Pro | 115 |
| 1013 | 151 | 107 | GLM-5.1 | 105 |
| 2029 | 150 | 116 | GLM-5.1 | 110 |

**Cohort.** CodeRouteBench contains 2,000 anonymized, rewritten requests from one enterprise. We froze three common assistance categories, giving 553 rows, then excluded 57 with a secondary security/compliance annotation. Only public IDs, taxonomy, acceptability labels, anomaly flags and recorded generation costs were projected from the pinned Parquet release. The replay table stores hashed IDs and the author’s split assignments. The cost-aware fitter sees training outcomes only. At request time the product must supply the category. Category inference, latency, tool execution and any retry costs are outside this comparison. The release judges candidate responses relative to the reference. It does not establish correctness by running a fix. Held-out request IDs are disjoint from training within each split; related requests and the overlapping sensitivity splits limit generalization.

**Reproduction.** From this directory run `python3 -m unittest test_score` and `python3 score.py` with Node on PATH. The scorer invokes the shipped Fusion fitter and lookup commands. To rebuild, download the pinned Parquet file and split JSON from [sources.json](sources.json), save them under the listed filenames, and run `python3 build.py /path/to/sources /path/to/rebuilt.jsonl` with PyArrow installed. Compare against [cases.jsonl](cases.jsonl). The full Parquet digest is checked when rebuilding from a local file. The study used column-range reads of the immutable Parquet commit and separately reproduced all five exact stratified author partitions. The [protocol](protocol.md) distinguishes prospective comparisons from the additional under-budget controls.

Derived from [SangforAI's CodeRouteBench](https://huggingface.co/datasets/SangforAI/CodeRouteBench), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The derived table selects a subset of requests, omits text and hashes identifiers. [Paper](https://arxiv.org/abs/2612.10245) · [Authors’ evaluation code](https://github.com/sangfor-ai-infra-research/CodeRouteBench/tree/d35c06a233a7eb41e1b336614acd3e36d072f78d)
