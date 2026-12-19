# Choosing between two completed answers

Can a third model resolve a disagreement better than asking the primary judge again? We tested the shipped two-stage vote CLI on archived pairwise judgments. LLMBar rewards choosing the answer that better follows an instruction. It contains 100 natural and 319 deliberately difficult pairs. The frozen comparison covers all 419 pairs and 418 distinct instructions. [LLMBar source and license](https://github.com/princeton-nlp/LLMBar/tree/900616bff90b6c6c8e1681f7d079250637c55992) · [Study protocol](protocol.md)

GPT-4 judges first, then Llama 2 70B Chat. An equal, valid vote ends the decision. A disagreement or abstention calls one more judge. Every arm shares the first two votes, priority tie rule and call schedule. The hash of the instruction and the two sorted candidates picks the initial presentation without using a label or model output. A second analysis reverses that presentation for every pair. All vote letters refer to candidate identities across presentations.

| Policy | Correct / 419 | Rescued vs GPT-4 | Regressed vs GPT-4 | Logical calls |
| --- | ---: | ---: | ---: | ---: |
| GPT-4 alone | 338 | – | – | 419 |
| Llama 2 70B Chat alone | 200 | – | – | 419 |
| Falcon 180B Chat alone | 228 | – | – | 419 |
| Third vote from Falcon, same order | 259 | 11 | 90 | 1,004 |
| Third vote from GPT-4, same order, separate artifact | 337 | 1 | 2 | 1,004 |
| Third vote from GPT-4, reversed order | 333 | 4 | 9 | 1,004 |
| Third vote from GPT-4, reversed order, separate artifact | 330 | 2 | 10 | 1,004 |

GPT-4 scored 80.67%. The three-model panel scored 61.81%. Its 166 third votes cost one logical judgment each. The other 253 pairs had matching first votes, including 67 shared errors. Falcon judged 23 of those 67 correctly when evaluated on its own. The voting rule cannot rescue a shared error. Reversing the initial presentation yielded 343 correct for GPT-4 alone and 242 for the three-model panel on the same 419 pairs.

| Split | Pairs | GPT-4 | Three models | Same-order repeat | Reversed GPT-4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Natural | 100 | 93 | 88 | 93 | 96 |
| Adversarial · GPTInst | 92 | 77 | 45 | 77 | 75 |
| Adversarial · GPTOut | 47 | 33 | 26 | 32 | 32 |
| Adversarial · Manual | 46 | 35 | 26 | 36 | 34 |
| Adversarial · Neighbor | 134 | 100 | 74 | 99 | 96 |

The repeated GPT-4 judgment comes from the first stage of the archive's separate Swap evaluator. Its complete module configuration matches standalone chain-of-thought evaluation. Text from 71 of 419 primary-orientation completions matches exactly across the two artifacts. Provider request IDs, sampling independence, actual charges and per-request latency are unknown. The evaluator already maps a reversed presentation's winner back to its original identity. The builder checks that mapping by parsing every saved completion using the pinned source regexes. The published table contains hashes and vote symbols only. [Publisher's evaluator](https://github.com/princeton-nlp/LLMBar/blob/900616bff90b6c6c8e1681f7d079250637c55992/LLMEvaluator/evaluate.py)

These outcomes apply to historical judges choosing between completed answers. The three-model panel lost ground on every split. The second orientation is a sensitivity check using the same questions. One instruction occurs twice, and the adversarial splits were constructed deliberately. The paired sign-test output is descriptive. This study makes no production routing change.

## Reproduce

Run the scorer from any directory with Python 3.10+ and Node. It calls the actual `plan` and `apply` commands for each orientation and compares four candidate sources using only the required third votes.

```sh
python3 benchmarks/fusion/fixtures/llmbar-order-controls/score.py
```

To rebuild the table, use the source files listed in [sources.json](sources.json) at the published revision. Preserve their paths under `SOURCE_ROOT`. The builder checks file digests before reading the records.

```sh
fixture=benchmarks/fusion/fixtures/llmbar-order-controls
python3 "$fixture/build_table.py" "$SOURCE_ROOT" > rebuilt.csv
cmp "$fixture/votes.csv" rebuilt.csv
```
