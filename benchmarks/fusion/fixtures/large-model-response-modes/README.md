# Choosing a large model and a response mode on the same question

Does a known workload label help choose which model to call and whether to request step-by-step reasoning? Each policy selects one archived completion per question. We compared DeepSeek-R1, Mixtral 8x22B Instruct and Palmyra Creative 122B on their direct and reasoning-prompted answers. DeepSeek-R1 has 671B total parameters and activates 37B per token. Mixtral has 141B total and activates 39B. [DeepSeek model card](https://huggingface.co/deepseek-ai/DeepSeek-R1) · [Mixtral release](https://mistral.ai/news/mixtral-8x22b)

## Transfer result

The router selected a family and response mode for each of six known workloads using 25 calibration questions per workload. We froze those choices and evaluated every eligible question from a separate shard. Of 3,000 questions, four also occurred in the first shard and 73 NaturalQA questions lacked real Palmyra responses in both modes. All rows for those questions were excluded. The remaining 2,923 distinct questions have all six answers. This transfer uses the upstream **train** shard, which our router never trained on.

| Policy | Credits out of 2,923 | Equal-workload accuracy | Estimated tokens |
| --- | ---: | ---: | ---: |
| Fixed DeepSeek-R1, reasoning prompt | 2,154 | 73.58% | 2,178,791 |
| DeepSeek-R1, choose mode by workload | 2,132 | 72.84% | 2,035,749 |
| Choose family and mode by workload | 2,116 | 72.31% | 1,385,783 |
| Globally selected fixed arm (Palmyra, reasoning prompt) | 2,090 | 71.11% | 1,415,533 |
| Choose family by workload, direct only | 2,082 | 71.16% | 1,577,424 |
| One calibrated family (Palmyra), choose mode by workload | 2,073 | 70.45% | 1,209,655 |

Fixed DeepSeek-R1 with the reasoning prompt was the best fixed arm on the initial 150-question test. On transfer the task router used 36.4% fewer estimated tokens and received 38 fewer credits. It gained 138 questions and lost 176, an equal-workload difference of −1.27 percentage points (paired 95% bootstrap interval −2.40 to −0.10). Against the fixed arm chosen on calibration, it gained 207 and lost 181, a difference of +1.19 points (−0.12 to +2.49). Against the single-family mode selector it gained 223 and lost 180, or +1.86 points (+0.51 to +3.22). Interval estimates resample questions within the six fixed workloads, conditional on the original fit. They do not quantify variation across new workloads or correct for comparing several policies.

The task router chose direct DeepSeek-R1 on BoolQ and TriviaQA, reasoning-prompted DeepSeek-R1 on NaturalQA, reasoning-prompted Mixtral on CommonsenseQA and HellaSwag, and reasoning-prompted Palmyra on SQuAD. The selected Mixtral arm lost 71 HellaSwag credits relative to fixed reasoning-prompted Palmyra. A perfect after-the-fact chooser across all six arms could collect 2,416 credits. That ceiling uses information unavailable when the request arrives. [Transfer results by arm and workload](transfer.json)

## Value at the same token allowance

After observing the initial and transfer results, we added a cost-matched diagnostic. A task-blind policy picks one of the six arms with the same probabilities on every request. For these additive expected scores and costs, the best such mixture under a single cost bound can be attained with at most two arms. The replay considers every affordable fixed arm and every pair straddling the budget. It maximizes **equal-workload accuracy**.

At the transfer router's 1,385,783 estimated tokens, even allowing the mixture to use the transfer grades to choose its probabilities yielded 71.02% expected accuracy (2,087.1 expected credits). The frozen task router reached 72.31%, a descriptive +1.29 points at the same estimated tokens. When fit only on calibration, the task-blind comparison selected fixed Palmyra with the reasoning prompt; its transfer cost exceeded the task route's by 29,750 tokens. The mixture estimates are expectations, not observed stochastic runs. This diagnostic has no independent cost-matched confirmation or provider-priced latency measurement.

## Design and measurements

- The [FusionFactory paper](https://arxiv.org/abs/2507.10540) releases the same models answering a question under two prompt templates. This makes response mode a separate experimental choice. The December [joint routing and reasoning-budget paper](https://arxiv.org/abs/2612.25546) studies a related choice with token allocations and queueing. Here only a binary prompt change is observed.
- [Opportunity Is Not Realizability](https://arxiv.org/abs/2608.08265) distinguishes the hindsight routing ceiling from what a pre-answer signal can deliver. [RouteGuard](https://arxiv.org/abs/2608.07583) shows how results can concentrate in a few workload groups. We fit only on the first half of the 50 questions in each workload of the partial-test shard. Question order uses a fixed salted digest. All six outputs for each question stay together. Removing the authors' exact mode suffix and normalizing whitespace lets us pair the same questions and check reference equality without using any outcome to join records.
- Workload-specific selection maximizes calibration credits, breaking ties by total tokens and fixed arm order. The single-family control chooses per-workload modes within each family, then picks the family with the highest overall calibration score. The initial test returned 113/150 for joint selection, 112 for fixed reasoning-prompted DeepSeek-R1, and 106 for the globally selected arm. No weights or policies were updated between that test and transfer. [Initial results](pilot.json)
- The archive uses normalized reference containment on BoolQ, NaturalQA, SQuAD and TriviaQA, and the last parenthesized letter on the two multiple-choice tasks. On transfer, 60 of the 470 credited BoolQ answers from reasoning-prompted DeepSeek-R1 mentioned both true and false. These are reasons to inspect agreement with human judgments. Multiple option mentions by themselves do not invalidate the last-letter grader. Token estimates use the authors' common GPT-2 tokenizer. No model was queried or downloaded for this replay. [Upstream grading and normalization](https://github.com/ulab-uiuc/FusionFactory/blob/ef62645a48b9e2167201047da047854415e2bc89/data_process/utils.py) · [Upstream token counting](https://github.com/ulab-uiuc/FusionFactory/blob/ef62645a48b9e2167201047da047854415e2bc89/data_process/llm_engine.py)

## Reproduce

Use the two Parquet files from the [pinned release](https://huggingface.co/datasets/ulab-ai/FusionBench/tree/3ccab4823df6c633891fec42aad74e75495f2f8b). Supply the partial-test file first and the optional train file for transfer. The script verifies each checksum. It requires Python and DuckDB (tested with 2.0.1), prints aggregate JSON and makes no network requests.

```sh
uv run --no-project --with duckdb==2.0.1 python replay.py "$PARTIAL_TEST"
uv run --no-project --with duckdb==2.0.1 python replay.py "$PARTIAL_TEST" --transfer "$TRAIN"
uv run --no-project --with duckdb==2.0.1 python -m unittest discover -p test_replay.py
```

The [disagreement handoff study](CHOICES.md) tests actual staged voting on two additional workloads using independently sourced answer keys.

[Routing after a 671B lead answers](OPPORTUNITY.md) measures where an independent family can rescue an answer, the cost of asking for confirmation, and the ceiling when only one family can supply the final choice.
