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

## Measured outcomes

| Route | Correct | Wrong | Unresolved | Staged calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen, limited view | 24 | 1 | 0 | 25 | 5,582 |
| Llama, limited view | 23 | 2 | 0 | 25 | 4,638 |
| Qwen, require both witnesses | 24 | 0 | 1 | 25 | 5,582 |
| Qwen, then a checked Qwen retry | 24 | 0 | 1 | 26 | 5,818 |
| Qwen, then a checked Llama peer | 24 | 0 | 1 | 26 | 5,806 |
| Qwen, all labels | 24 | 1 | 0 | 25 | 5,692 |
| Llama, all labels | 24 | 1 | 0 | 25 | 4,789 |

The witness check caught Qwen's sole wrong answer without rejecting any correct final prediction. Only one task escalated. Neither alternate could recover it. A perfect chooser from the limited Qwen/Llama pair could solve 24; a chooser from the two Qwen attempts had the same ceiling. The one-call witness check therefore achieved the same coverage and accuracy as both cascades on these tasks. Giving all known labels to the second-stage Qwen or Llama still delivered a wrong answer on the sole escalation. The original five controls used 125 actual local calls and 26,290 tokens, with no clipping or malformed responses. [Paired results and category breakdown](observations.json)

## Additional labels and query presentation

For Qwen we filled in the two missing combinations: limited demonstrations with only the final queries, and all five labelled demonstrations with the same mixed query list. These controls were specified before inspecting the original predictions or grades. All four combinations solved exactly the same 24 tasks. At fixed query shape, the two additional labelled rows cost 1,038 tokens with the mixed list and 1,057 with the final-only list. Requesting final outputs only saved 947 or 928 tokens respectively. Query count, positions, and sometimes final-query order change together in this last comparison. All responses were complete and well formed.

The two additional arms used 50 genuine Qwen calls and 11,255 tokens. Across both studies we acquired 175 calls and 37,545 tokens. The presentation study reuses the two original corners. [Four-way comparison](presentation-observations.json)

```sh
node infer.mjs acquire "$RUN" presentation
python3 presentation.py "$RUN"
```

## Transfer to named operations with few examples

The original formatting set rarely distinguishes a second model from the primary. For a fresh test, we selected 35 publicly named text-formatting files from [the separate Euphony subdirectory](https://github.com/SyGuS-Org/benchmarks/tree/13c8deb68a873635879c9a69bc78caebd340f646/lib/PBE_SLIA_Track/euphony) before reading the rows. Selection covered adding a line break, cleaning phone text, creating an email address, extracting, joining, replacing, splitting, stripping, and removing text. Nine files used a signature outside the supported string-input/string-output format. Six had too few usable rows. The 20 enrolled tasks shared no complete input/output pair with any original formatting source or another enrolled task.

One paired view includes the human-readable operation name supplied by the benchmark author. The other omits it. Within each model, all examples, unknown queries, their order, output cap, seed and settings are otherwise identical. The source filename is a proxy for a user's brief and can state a transformation directly. No hidden output or source grammar was used as a description.

Seventeen tasks had just three usable examples, yielding one demonstration, one hidden witness and one final query. The other three had four or five usable rows. In total the study grades 21 final queries, weighting the 20 tasks equally. We acquired Qwen and Llama on titled and untitled limited views, one Qwen retry on the titled view and all-label titled controls for both families. The paired report measures both changed successes and lost successes, as well as actual acquisition and staged inference costs.

```sh
python3 intent_prepare.py "$CACHE" "$INTENT"
node infer.mjs acquire "$INTENT" intent
python3 score.py "$INTENT" --intent
```

| Route on 20 operations | Correct | Wrong | Unresolved | Staged calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen, title omitted | 13 | 7 | 0 | 20 | 3,038 |
| Qwen, title supplied | 15 | 5 | 0 | 20 | 3,197 |
| Llama, title omitted | 16 | 4 | 0 | 20 | 2,816 |
| Llama, title supplied | 13 | 7 | 0 | 20 | 2,975 |
| Qwen, all labels and title | 16 | 4 | 0 | 20 | 3,236 |
| Qwen, then checked Qwen retry | 14 | 2 | 4 | 24 | 3,807 |
| Qwen, then checked Llama | 15 | 2 | 3 | 24 | 3,778 |
| Qwen, then Qwen with all labels | 15 | 5 | 0 | 24 | 3,818 |
| Qwen, then Llama with all labels | 17 | 3 | 0 | 24 | 3,795 |

At identical examples and query positions, the title rescued three tasks and lost one for Qwen. It rescued one and lost four for Llama. Qwen failed the witness on four tasks. Giving Llama the witness answer on those four rescued two tasks over the same four escalations to Qwen, with zero lost successes and 23 fewer tokens. Compared with giving Qwen all labels on every task, the cascade gained three tasks and lost two at four extra calls and 559 extra tokens. Compared with the equally strong untitled Llama single, it gained two and lost one. The small net advantage comes from different individual outcomes in each comparison.

Picking the correct titled limited response in hindsight could solve 18 tasks with Qwen and Llama, or 15 with two Qwen attempts. The checked two-family route actually solved 15. The 17-task result uses a different fallback that sees additional labels. The author-supplied title and the concentration of one-demo tasks limit transfer to real user requests. All seven arms together used 140 local calls and 21,508 tokens. All responses were complete and parseable. [Paired results and subgroup counts](intent-observations.json)
