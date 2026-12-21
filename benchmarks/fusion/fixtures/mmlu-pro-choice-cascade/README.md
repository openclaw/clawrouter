# A third model on multiple-choice disagreements

When two models choose the same valid option, a third vote cannot change a three-model majority. The caller can stop after two answers. This study tests how often that saves a call and whether the vote improves on the strongest individual model.

We froze the models, four subjects, data split and decision rules before reading the archived predictions. The pool contains Mistral Large 2407 (123B), DeepSeek-V2-Chat-0628 (236B total parameters in the V2 family) and a quantized Llama 3.1 70B Hanami variant. These are community-submitted 2024 outputs. The join uses identical question text and ordered options wherever a prediction is available. [Prediction archive](https://huggingface.co/datasets/leafspark/MMLU-Pro-Results/tree/a257218df826a184c0b76a301fcb18562355ada8) · [Mistral Large](https://mistral.ai/news/mistral-large-2407) · [DeepSeek-V2](https://arxiv.org/abs/2405.04434)

The official test release has 2,513 unique business, economics, history and philosophy items. Hash the exact question and ordered options to split 834 calibration items from 1,679 held-out items. Calibration ranks the models in the order above. Hanami wins history calibration and Mistral wins the other three subjects. Subject-specific selection ties Mistral at 1,211 on holdout, with 23 rescues and 23 regressions. An absent, invalid or misaligned prediction abstains and earns zero solo credit. The official denominator is preserved. DeepSeek had three missing inputs and one unmatched archival input. One economics label disagreed with the official answer in the Mistral and DeepSeek archives. There were also 23 invalid Mistral answers, 39 invalid DeepSeek answers and four invalid Hanami answers. The table contains only hashes, subjects, answer letters and option counts. [Official release](https://huggingface.co/datasets/TIGER-Lab/MMLU-Pro/tree/510f79e14b00e56dc7d226e6c80279aaca699ad3) · [Aligned choices](choices.csv)

| Held-out subject | Items | Mistral correct | Cascade correct | Rescued | Regressed | Third answers used |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Business | 522 | 370 | 386 | 22 | 6 | 144 |
| Economics | 562 | 442 | 448 | 21 | 15 | 115 |
| History | 256 | 165 | 169 | 7 | 3 | 77 |
| Philosophy | 339 | 234 | 222 | 4 | 16 | 117 |
| **Total** | **1,679** | **1,211** | **1,225** | **54** | **40** | **453** |

The strongest individual scored 72.13%. The cascade scored 72.96%, the same as collecting every third vote. It used 3,811 answers, versus 5,037 for three unconditional calls and 1,679 for Mistral alone. DeepSeek scored 1,121 and Hanami 1,034. A subject-weighted vote scored 1,223 with all three answers. Knowing which model was right would have reached 1,399. The executable cascade gained nine correct answers among the 1,634 items with all three valid predictions (1,207 versus 1,198).

As a sensitivity check, keeping the two predictions for the one input with mismatched archival labels gives Mistral 1,212 and the cascade 1,225 on the same 1,679 items (53 rescues, 40 regressions, 452 third answers). That version aligns on inputs alone and uses the official answer only for grading.

The 14-item net gain is small. An exploratory exact paired test on the 94 changed correctness outcomes gives a two-sided p-value of 0.180. The archive supplies one prediction per model and input, so a same-model retry comparison, live latency and token-cost savings remain unmeasured. Philosophy lost twelve correct answers. The vote requires a shared list of choices and an explicit tie order.

## Use the cascade

Give the file tool two answers per question in preferred-model order. Each row of `pairs.jsonl` has a unique string ID and two to ten options labeled consecutively from A. A trimmed letter is valid regardless of case. Use JSON null for an unavailable response. Free text and out-of-range letters abstain.

```jsonl
{"id":"q1","option_count":3,"first":"A","second":"A"}
{"id":"q2","option_count":3,"first":"B","second":"C"}
```

The current planner also skips the third call when one of the first two models abstains and the other returns a valid letter. That letter would win a tie with the third worker. The historical study above counted third calls using agreement alone.

From the repository root, print the IDs requiring a third call. For this example the plan is `["q2"]`. Collect third answers for those IDs with the same question and option order.

```sh
node scripts/fusion-choice-cascade.mjs plan pairs.jsonl
```

With `{"id":"q2","third":"C"}` in `thirds.jsonl`, apply emits A for q1 and C for q2, in input order. A full archived third-answer file also works. Missing required third rows fail before any output. For a three-way tie, select the first valid answer in model order. If all abstain the answer is null. The file tool uses the same exact-vote engine as the OpenAI-compatible client. For interactive requests, configure that client with three equal weights and priorities in preferred-model order. The caller owns model requests and their cost. [Client configuration](../../../../docs/fusion-benchmark.md#run-a-panel-against-an-endpoint)

```sh
node scripts/fusion-choice-cascade.mjs apply pairs.jsonl thirds.jsonl
node --test test/fusion-choice-cascade.test.mjs
```

To let the third model settle a three-way tie, pass the same option to both commands. Two matching valid answers still settle the vote immediately. When either early answer is missing, the third model can now change the result. If the third abstains, the first valid early answer wins. [Evaluation with a larger adjudicator](../large-model-response-modes/CHOICES.md)

```sh
node scripts/fusion-choice-cascade.mjs plan pairs.jsonl --tie-break third
node scripts/fusion-choice-cascade.mjs apply pairs.jsonl thirds.jsonl --tie-break third
```

## Review agreeing free-text answers

Pass `--review-mentioned-options` to both phases when the workers answer in prose and put their final label in parentheses. The parser takes the last parenthesized single ASCII letter or digit, ignoring case. A missing label or a final label outside the allowed options counts as an abstention. By default the options start at A. To preserve original labels such as `1` through `4`, supply an `option_labels` array of distinct uppercase letters or digits matching `option_count`.

For example, this pair agrees on B after the first worker also considered A.

```json
{"id":"q1","option_count":3,"first":"I considered (A). My answer is (B).","second":"My answer is (B)."}
```

The plan requests `q1`. With `{"id":"q1","third":"My answer is (C)."}` in the sparse review file, apply delivers C with `votes_used: 3`. If the reviewer abstains, apply keeps B and still counts three calls. An agreement with no competing allowed mention uses two calls. Other cases follow the configured tie rule. These commands reproduce the [archived Palmyra review policy](../large-model-response-modes/AGREEMENTS.md).

```sh
node scripts/fusion-choice-cascade.mjs plan pairs.jsonl --review-mentioned-options --tie-break third
node scripts/fusion-choice-cascade.mjs apply pairs.jsonl thirds.jsonl --review-mentioned-options --tie-break third
```

## Reproduce the benchmark

Run `python3 score.py` here for the calibration order, all individual and fused scores, and switches by subject. The scorer uses the standard library. For the secondary weighted vote, calibration adds one correct and one incorrect pseudo-observation per model and subject, conditional on valid responses. A vote with estimated odds `p / (1-p)` gets weight `log((K-1) * p / (1-p))` for a question with K options. Ties follow the calibrated model order.

To rebuild the table, put the twelve prediction files under `$SOURCE_ROOT/results/` and the official test Parquet file under `$SOURCE_ROOT/official/`, preserving paths from the pinned repositories. Install PyArrow 18.1.0 for this step. [Source file digests](sources.json)

```sh
python3 build_table.py "$SOURCE_ROOT" > rebuilt.csv
cmp choices.csv rebuilt.csv
python3 build_table.py "$SOURCE_ROOT" --allow-label-mismatch > input-aligned.csv
python3 score.py input-aligned.csv
```

The [free-text agreement transfer](AGREEMENT-TRANSFER.md) checks the review trigger against these same held-out questions using the original model responses.
