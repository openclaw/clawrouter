# Large-model selection from known text transformations

This study asks whether to reserve known outputs for checking a second model or give them to one model as demonstrations. It uses benign text-formatting tasks from the [SyGuS competition string-example collection](https://github.com/SyGuS-Org/benchmarks/tree/13c8deb68a873635879c9a69bc78caebd340f646/lib/PBE_SLIA_Track/from_2018). Related research on process feedback for programming by example motivates checking the intended behavior of examples. Here the models predict strings directly. [PRM-PBE](https://proceedings.mlr.press/v306/fang26j.html)

We pinned all 27 named long, non-repeat variants for names, phone formats, institution labels and bicycles. Two tasks had duplicate complete input/output maps. The 25 remaining tasks contain nine name tasks, eleven phone tasks, four institution tasks and one bicycle task. These task counts should not be interpreted as 25 independent application domains. Only literal string input/output constraints were used. The source grammars and task names were never sent to a model.

Every enrolled task supplied three demonstration rows, two witness rows whose correct outputs the evaluator already knew, and two previously unseen final queries. Within the limited-input arm all four queries were mixed in fixed hash order, and their roles were hidden. The all-label control instead included the two witness rows as additional demonstration examples and requested only the two final outputs. On twelve tasks the final queries also changed relative order. An arm passes a task only when both final output strings match exactly, including spelling, whitespace, case and punctuation.

Qwen3-Coder-Next 79.7B and Llama 3.3 70B made independent predictions on both views. A separate Qwen seed supplied a same-model retry on limited inputs. All requests used 4,096 context tokens, a 144-token generation limit, temperature 0.4 and constrained JSON output. A gated route retains Qwen when both witnesses pass and otherwise reads its alternate. A limited-input alternate must also pass both witnesses. An all-label alternate has already seen their labels and its final predictions are delivered if well formed. A wrong final prediction can pass both witnesses.

## Reproduce

Use a directory for the verified source cache and a separate run directory for visible packets, private labels and native receipts. The local runner uses the same pinned Ollama tags and digests as the earlier large-model studies. The public measurements contain counts and hashes. Source examples and individual model outputs stay in the run directory.

```sh
python3 prepare.py "$CACHE" "$RUN"
node infer.mjs acquire "$RUN"
python3 score.py "$RUN"
```
