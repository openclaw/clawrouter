# Resolving two meanings of the same name

A search assistant can find a real organization or person and still link a user to the wrong one. ShadowLink supplies real passages where the same words refer to different entities. The VES replication independently supplies candidate URIs and four numeric scores for each one. This fixture tests the linking decision after retrieval has supplied the intended entity. [ShadowLink paper](https://aclanthology.org/2021.emnlp-main.820/) · [Archived VES scores](https://doi.org/10.5281/zenodo.23757560)

## Inputs and controls

The two pinned source files contain 1,808 passages. The VES archive contains 1,800 rows, including 388 skipped at source. Eight original rows have no archive key. Checks on the source join, markup, mention spans, identity and shared candidate lists leave 186 disjoint pairs of passages with 2–12 candidate URIs. The first 16 names in a salted hash order form the development set. The next 32 form the held-out comparison. Each pair contains the more common and the overshadowed meaning. Neither reader sees the paired passage.

Each reader receives the marked passage and the candidate titles. The prompts omit archive scores and subgroup information. The baseline rankers use lexical similarity, semantic similarity, popularity, or a fixed semantic/popularity blend. Tied numeric scores use a hash of the URI. The archive stores rounded scores, so its original tie order can differ.

Fit the lead reader and the archive ranker on development accuracy. The primary fusion returns the lead's choice immediately when it agrees with the archive. Otherwise ask a second model to read the passage with the options reversed and relabeled, and choose the higher archive-ranked valid answer from the two. If both outputs are invalid, use the archive's choice. The matched control uses the lead model for that second call. The agreement variant overrides the archive only when the two reads agree. A separate control fits a retrieval-margin threshold on development with ties resolved toward fewer reader calls. [Self-MoA](https://arxiv.org/abs/2502.00674)

The comparison acquires both option orders for each quantized model on the local Ollama endpoint. It charges each route for the actual requests that route consumes. These are replayed usage totals from a shared acquisition. Elapsed times include local model loading and batching order. The public result contains aggregate scores and hashed group identifiers. The private journal stores model outputs with their request hashes.

## Held-out result

| Route | Correct / 64 | Common / 32 | Overshadowed / 32 | Both passages / 32 | Calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive alone | 44 | 28 | 16 | 14 | 0 | 0 |
| Qwen3-Coder-Next 79.7B | 47 | 27 | 20 | 16 | 64 | 13,510 |
| Llama 3.3 70.6B | 49 | 28 | 21 | 19 | 64 | 13,502 |
| Development-fitted margin | 48 | 28 | 20 | 18 | 42 | 8,563 |
| Llama with a reversed Llama reread | 52 | 30 | 22 | 21 | 81 | 17,326 |
| Llama with a reversed Qwen reading | **53** | **31** | **22** | **21** | 81 | 17,337 |

On development, Llama scored 24/32, Qwen 20/32 and the selected semantic/popularity ranker 19/32. The two-reader route corrected four held-out choices and lost zero relative to Llama alone. Seventeen of the 64 passages triggered a second call. Relative to the identical same-family route the peer gained one choice and lost zero. Both agreement-only variants scored 50/64. The incremental family effect rests on one passage. The independent archive's rank helped adjudicate the second readings even though it was less accurate on its own. Across development and test, acquisition used 384 local calls and 82,418 tokens. [Full paired results](contextual-entity-results.json)

## Reproduce

Get the two JSON files from the authors' pinned dataset revision. Save the VES archive as `ves.zip` in the same directory. The loader verifies SHA-256 for each file. No extraction is required. [Top.json and Shadow.json](https://huggingface.co/datasets/vera-pro/ShadowLink/tree/fb8c5af3e97f49a827f2eeac4b4677bce882f92f) · [VES archive](https://doi.org/10.5281/zenodo.23757560)

```sh
python3 -B contextual_entity.py acquire DATA_DIR entity.jsonl
python3 -B contextual_entity.py replay DATA_DIR entity.jsonl --expect-sha256 JOURNAL_DIGEST
```
