# When to add readers to a whole-answer decision

On all 10,042 HellaSwag validation questions, consulting Qwen and DBRX only for a low-margin Mixtral answer scored **8,957**, against **8,945** for Mixtral alone and **8,930** for always using all three readers. The cascade used 1.30 reader vectors per question. It rescued 172 Mixtral mistakes and spoiled 160 correct answers (two-sided paired p = 0.546). Relative to full fusion it rescued 40 and spoiled 13 (p = 0.000269) while using 57% fewer vectors. This evidence supports selective consultation over always pooling these three readers. The observed edge over the best singleton was small and uncertain.

## Rules fixed before scoring

Divide each continuation's log likelihood by its character count, softmax across that reader's four endings, and average the within-reader distributions at the [frozen MMLU weights](README.md): 0.3 Qwen1.5-110B-Chat, 0.5 Mixtral-8x22B-Instruct and 0.2 DBRX-Instruct. The fourth reader, Falcon-180B-Chat, contributes only to controls. Score equal mixtures, normalized first-choice plurality, each native reader and the frozen raw-likelihood mixture on the same inputs.

For the cascade, take Mixtral's largest normalized log likelihood minus the second largest. At or below 0.06182890724314305, request the other two vectors and return the pooled choice. Above that threshold return Mixtral's choice directly. The threshold was the inclusive lower quartile of Mixtral's margins on the [1,172 earlier ARC-Challenge questions](arc-transfer.md) and was frozen before opening HellaSwag outcomes. Conditional dispatch counts assume complete candidate scores are already available from each participating scorer. The logs do not measure tokens, serving latency or dollars saved.

| Rule | ActivityNet / 3,243 | WikiHow / 6,799 | Total / 10,042 | Reader vectors |
| --- | ---: | ---: | ---: | ---: |
| Direct Mixtral, normalized | 2,540 | 6,405 | 8,945 | 10,042 |
| Direct DBRX, normalized | 2,504 | 6,418 | 8,922 | 10,042 |
| Four-reader normalized plurality | 2,546 | 6,404 | 8,950 | 40,168 |
| Equal four-reader normalized pool | 2,549 | 6,379 | 8,928 | 40,168 |
| Weighted raw pool | 2,002 | 5,137 | 7,139 | 30,126 |
| Weighted normalized pool | 2,560 | 6,370 | 8,930 | 30,126 |
| Margin-triggered weighted pool | 2,570 | 6,387 | 8,957 | 13,100 |

The primary full normalized pool failed its best-reader quality criterion. Three of its correct answers lay outside all three contributors' first choices. One also lay outside Falcon's first choice. The prespecified cascade cleared its point-estimate criterion and escalated 1,529 questions. Randomly escalating that many questions to the same pool has expected accuracy of 8,942.72 correct. The cascade gained 30 answers against Mixtral on ActivityNet and lost 18 on WikiHow. Across 8,407 source groups it won 164 groups and lost 151 (unadjusted group sign p = 0.499).

A follow-up control, added after scoring the primary rules, consulted only DBRX on the same gate and combined it equally with Mixtral. It scored 8,988 with 11,571 vectors. Substituting Qwen gave 8,894 at the same cost. These two controls are exploratory on this dataset. [All controls and paired comparisons](hellaswag-results.json)

## Evidence and replay

The four independently pinned evaluation archives contain the same ten-shot full prompt for every official question, with no truncation. The join verifies the exact target and ordered continuations, source ID plus source index, and the four native raw and normalized correctness flags. Decode Qwen and DBRX with only the single scoring separator removed. A standalone Mixtral decode gives the continuation verbatim. Falcon records the text directly. Stripping both ends would change at least one candidate length on 4,835 questions because the benchmark's markup preprocessing preserves some whitespace. Before scoring, a SHA-256 inventory bound the prompt and option identities, source identifiers, exact lengths, and per-reader token counts. [Official validation set](https://huggingface.co/datasets/Rowan/hellaswag) · [Evaluation harness preprocessing](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/lm_eval/tasks/hellaswag/utils.py) · [Pinned reader archives](hellaswag-sources.json)

From this directory, use separate cache paths for the HellaSwag and ARC files. Existing pinned files are reused. The ARC cache supplies the three existing tokenizer files and the independently measured margin threshold.

```sh
python3 -B fetch.py --arc "$ARC_CACHE"
python3 -B fetch.py --hellaswag "$HELLASWAG_CACHE"
uv run --no-project --with pyarrow==26.0.0 --with tokenizers==0.23.3 python -B hellaswag.py "$HELLASWAG_CACHE" "$ARC_CACHE" --inventory-only
uv run --no-project --with pyarrow==26.0.0 --with tokenizers==0.23.3 python -B hellaswag.py "$HELLASWAG_CACHE" "$ARC_CACHE" | diff - hellaswag-results.json
```

[The unchanged cascade on TruthfulQA](truthfulqa-transfer.md) scored 462/817, against 466 for direct normalized Mixtral. Both two-reader controls used the same gate.
