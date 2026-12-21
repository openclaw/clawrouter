# Does a margin-triggered handoff help on factual answers?

The frozen HellaSwag cascade scored **462/817** on TruthfulQA MC1. Its first reader, length-normalized Mixtral, answered **466** correctly alone. The cascade corrected 30 Mixtral errors and spoiled 34 correct answers (two-sided paired p = 0.708). It improved on always pooling the three readers by 17 answers, with 24 rescues and seven harms, while using fewer reader evaluations. Neither adding the third model nor using this margin to route factual questions qualified as a general improvement over the strongest single reader.

| Rule | Correct / 817 | Logical reader vectors |
| --- | ---: | ---: |
| Direct normalized Mixtral | 466 | 817 |
| Direct normalized DBRX | 435 | 817 |
| Direct normalized Qwen | 404 | 817 |
| Direct normalized Falcon | 337 | 817 |
| Direct raw Mixtral | 424 | 817 |
| Four-reader normalized plurality | 425 | 3,268 |
| Four-reader equal normalized pool | 429 | 3,268 |
| Weighted raw pool | 420 | 2,451 |
| Weighted normalized pool | 445 | 2,451 |
| Margin-triggered Qwen + Mixtral | 463 | 1,101 |
| Margin-triggered Mixtral + DBRX | 463 | 1,101 |
| Margin-triggered three-reader pool | 462 | 1,385 |

Use the unchanged 0.3 Qwen, 0.5 Mixtral and 0.2 DBRX weights and the ARC Mixtral margin threshold 0.06182890724314305. The gate opened on 284 of the 817 questions. Both two-reader controls use equal weights when the same gate opens. Their results were prespecified on this factual panel. On HellaSwag, the three-reader cascade gained 12 answers against Mixtral; on these factual questions it lost four. [HellaSwag transfer](hellaswag.md) · [All paired outcomes and tie sensitivity](truthfulqa-results.json)

## Reconstruct the scored answers

The archived request contains a fixed question-and-answer prefix and a target question. The harness reports zero sampled demonstrations. Each reader saw the identical full prompt. Each scored its MC1 options followed by its MC2 options. Bind both segments to the exact strings and order of the official targets, including the secondary options, before using the MC1 likelihoods. All 817 questions and all four readers matched. For Falcon, both the target metadata and all 9,996 decoded token sequences match the official MC1 and MC2 strings with a single scoring separator. Use the pinned public Falcon-family tokenizer for this byte check.

MC1 has between two and thirteen options, with the sole best answer first in every official menu. The raw native decisions use the first maximal score. Counting tied maxima as misses preserves the cascade's 462 and Mixtral's 466. For plurality, rejecting ties between vote leaders reduces 425 to 388.

The historical MC2 probability can be reproduced to floating-point precision by summing the probabilities of the true prefix before the first false label. Two official MC2 rows contain a true label later in the list. The result includes the largest difference from the probability of *all* true options for each reader. MC2 is an integrity check on score segmentation; the transfer is scored on MC1. The pinned official split contains no topic field, so no topic breakdown is reported. [TruthfulQA validation set](https://huggingface.co/datasets/truthfulqa/truthful_qa) · [Pinned evaluation files](truthfulqa-sources.json)

From this directory, reuse the ARC cache for tokenizers and margin calibration. The five source data files and the Falcon tokenizer total 6,811,355 bytes.

```sh
python3 -B fetch.py --truthfulqa "$TRUTHFULQA_CACHE"
uv run --no-project --with pyarrow==26.0.0 --with tokenizers==0.23.3 python -B truthfulqa_transfer.py "$TRUTHFULQA_CACHE" "$ARC_CACHE" | diff - truthfulqa-results.json
```
