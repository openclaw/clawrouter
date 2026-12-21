# Does asking the deciding voter to reconsider improve its answers?

A local Qwen3-Coder-Next (79.7B total parameters) and Llama 3.3 (70B) each answer the same multiple-choice question. If their valid labels match, the client stops. Otherwise, Llama answers again. The experiment changes one thing on that deciding call: the system prompt asks Llama to compare the options and check the most plausible alternative. The control sends the original request again. Neither worker sees the other's answer.

## Results

| Route | CommonsenseQA / 40 | HellaSwag / 40 | Total / 80 | Calls if served | Prompt + completion tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen direct | 34 | 37 | 71 | 80 | 12,103 |
| Llama direct | 29 | 38 | 67 | 80 | 12,236 |
| Llama with review instruction | 29 | 38 | 67 | 80 | 13,746 |
| Direct pair, then Llama with review instruction | 29 | 38 | 67 | 170 | 25,880 |
| Direct pair, then fresh direct Llama repeat | 29 | 38 | 67 | 170 | 25,693 |

The extra instruction changed zero of Llama's 80 answers. On the ten initial disagreements Qwen was right seven times and Llama three times. Both deciding variants repeated Llama's first label on all ten, so both panels rescued three answers relative to Qwen and lost seven. On 70 initial agreements, both models were right on 64 and wrong on six. Perfect selection between the two direct answers could have scored 74/80. That hindsight ceiling requires knowing which voter is right on each disagreement. The strongest tested single scored 71/80.

The acquisition made 250 actual model calls, used 39,439 tokens and spent 577.4 seconds across the individual requests. All 250 returned valid labels and usage. The table accounts for the subset of acquired responses that each policy would dispatch. Same-question receipt replay verified every request body for both three-worker routes. This small two-workload study supports keeping this prompt out of a default route. [Complete results, timings and receipt-set digest](live-observations.json)

## Method

Select 40 CommonsenseQA and 40 HellaSwag validation questions using the smallest SHA-256 values of `choice-worker-instruction-v1/` followed by the canonical question-and-options digest within each task. Remove content appearing multiple times in the official train and validation files or anywhere in the two cached FusionBench shards for these tasks, across models and response modes. The prompts preserve each official option's position. Grade exact labels against independently pinned answer keys. Raw questions, keys and per-call receipts remain in the local cache. [Official input pins](everyday-sources.json) · [FusionBench archive](https://huggingface.co/datasets/ulab-ai/FusionBench/tree/3ccab4823df6c633891fec42aad74e75495f2f8b)

The public vote client sends both local model tags to the same OpenAI-compatible chat endpoint at temperature zero. It requests a JSON label or null, allowing up to 256 completion tokens. The reviewed view adds “Compare the allowed options against the question. Check the most plausible alternative before choosing your final answer.” It has the deciding vote when all three labels differ. Quantized model digests and the Ollama version are recorded locally.

Acquire Qwen direct, Llama direct and reviewed Llama for every question in model batches. Actually repeat the direct Llama request only for first-pair disagreements or missing labels. The two staged panels are offline executions of the public client over the resulting receipts. Each dispatched request body must match the hash of the corresponding real request. This separates measured model calls from the costs of running either policy alone. Token totals use the local server's usage fields. Elapsed times in the observations include model loading and local cache effects under the acquisition order. Measuring production request latency would require running the staged panel in serving order.

## Reproduce

Use the [pinned local cache layout](DEFERRED.md) and the two [pinned model tags](../live-ordinal-instructions/cases.mjs) already available in Ollama. From this directory, set `RUN` to a private study directory. Running acquisition dispatches up to 320 local requests. Scoring requires only the sealed receipts, input files and installed Node.js.

```sh
umask 077
uv run --no-project --with duckdb==2.0.1 python live_prepare.py "$CACHE" "$RUN"
node live_acquire.mjs "$RUN"
node live_score.mjs "$RUN"
```

A completed receipt is reused. An exclusive attempt file without a matching receipt stops dispatch at that case so an interrupted call can be reconciled. Input and label digests are pinned separately, and the acquisition path reads only inputs. Scores on public benchmarks may reflect model pretraining exposure. This experiment qualifies an opt-in prompt on two workloads.

The [peer-evidence follow-up](PEER.md) gives the deciding model anonymous labels and short supporting observations on a fresh cohort.
