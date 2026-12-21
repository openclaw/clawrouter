# Do the MMLU weights transfer to ARC-Challenge?

The frozen Qwen/Mixtral/DBRX mixture scored **820/1,172** on ARC-Challenge. The strongest raw singleton, Qwen, scored 823. Mixtral scored **852/1,172** using the archive's native answer-length normalization. The four-reader equal raw pool scored 822. The mixture failed both transfer criteria. It corrected 76 of length-normalized Mixtral's errors while spoiling 108 correct answers. All 820 successes appeared among the four raw first choices.

| Rule | Correct / 1,172 | Reader score vectors per question |
| --- | ---: | ---: |
| Qwen, raw / length-normalized | 823 / 844 | 1 |
| Mixtral, raw / length-normalized | 804 / 852 | 1 |
| DBRX, raw / length-normalized | 782 / 795 | 1 |
| Falcon, raw / length-normalized | 719 / 746 | 1 |
| Plurality | 818 | 4 |
| Equal pool | 822 | 4 |
| Top two, equal weights | 820 | 2 |
| Frozen 0.3 Qwen, 0.5 Mixtral, 0.2 DBRX | 820 | 3 |

The [MMLU study](README.md) scored four single-token labels per question. ARC readers score the whole candidate continuation. To reproduce native length normalization, divide each raw log likelihood by the number of characters in its answer string before taking the argmax. This improved every singleton here. The original mixture used raw scores; its weights and rule were transferred unchanged. The experiment did not fit weights or a new length correction on ARC.

## Align the actual continuations

Use the same four archived evaluation runs and every official test question. Four questions have three options, 1,165 have four and three have five. Join on question **and ordered options** because two question texts occur with multiple menus. Each join must be one-to-one across all readers and the official key. Validate identical full prompt text, 25 effective demonstrations and zero truncations.

The older Falcon archive supplies the continuation strings. The three other archives preserve token IDs. Decode Qwen and Mixtral with the tokenizer JSON files at the model revisions recorded by their evaluation runs. Decode DBRX with the public GPT-4 byte vocabulary. Check every option from every reader against the official answer text and ordering, allowing whitespace normalization. Check every raw and length-normalized correctness flag before scoring fusion. No new model calls. [DBRX tokenizer description](https://www.databricks.com/blog/introducing-dbrx-new-state-art-open-llm) · [ARC test source](https://huggingface.co/datasets/allenai/ai2_arc) · [Pinned archives and decoding files](arc-sources.json) · [Aggregate results](arc-results.json)

From this directory, set `CACHE` to a directory for the ARC files. Replay only reads local data.

```sh
python3 -B fetch.py --arc "$CACHE"
uv run --no-project --with pyarrow==26.0.0 --with tokenizers==0.23.3 python -B arc_transfer.py "$CACHE" | diff - arc-results.json
python3 -B -m unittest -q
```

[Full-answer normalization and selective consultation on HellaSwag](hellaswag.md) uses ARC's Mixtral margin to decide when to add readers on a different dataset.
