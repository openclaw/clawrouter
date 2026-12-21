# Who should settle a disagreement?

Mixtral 8x22B and Palmyra Creative 122B first answer the same multiple-choice question independently. If both return the same valid choice, it has a majority and the caller stops. Otherwise, a third independent answer can settle the vote. We compared DeepSeek-R1 671B with a reasoning-prompted second Mixtral view on the exact same escalations. The adjudicator sees the original question. The existing fixed-choice vote runner controls scheduling, majority and priority. [Caller](../../../../scripts/fusion-exact-vote.mjs)

## Results

On the 100-question pilot, giving DeepSeek the third vote and tie priority solved 98. A second Mixtral view on the same 13 escalations solved 91. The best fixed arm solved 95 and was frozen as the transfer comparator. On the separate 998-question transfer, that same fixed model held its lead over the panel.

| Transfer policy | Correct | Wrong | Unanswered | Staged calls | Estimated tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Palmyra reasoning prompt, pilot-best fixed arm | 922 | 74 | 2 | 998 | 508,217 |
| Mixtral direct | 821 | 169 | 8 | 998 | 171,658 |
| DeepSeek-R1 reasoning prompt | 876 | 82 | 40 | 998 | 695,283 |
| Mixtral + Palmyra, DeepSeek adjudicates and breaks ties | 920 | 78 | 0 | 2,212 | 482,224 |
| Same first pair, prompted Mixtral adjudicates and breaks ties | 884 | 114 | 0 | 2,212 | 358,191 |
| Same first pair and DeepSeek, first voter breaks ties | 906 | 92 | 0 | 2,187 | 464,751 |
| Two initial Mixtral views, DeepSeek adjudicates and breaks ties | 891 | 107 | 0 | 2,133 | 471,303 |
| All three votes on every question, DeepSeek breaks ties | 920 | 78 | 0 | 2,994 | 1,008,968 |

- DeepSeek adjudicated 216 questions. Against Mixtral's alternate view on those same questions, it rescued 57 and lost 21 (two-sided exact matched test, p = 0.000056). The net gains were 27 on ARC-Challenge and nine on OpenBookQA. Both routes had the same call count. DeepSeek used an additional 124,033 estimated tokens.
- Giving DeepSeek tie priority gained 21 and lost seven relative to first-voter priority. It used 25 more third calls because a single valid early vote can no longer settle a potential tie. Stopping when the outcome was decided skipped 782 third calls and preserved every full-vote answer.
- Against the strongest fixed arm, the panel gained 32 and lost 34 (p = 0.90). It used 25,993 fewer estimated tokens and 1,214 more staged calls. Multiple comparisons and shared benchmark families limit generalization. These archived calls have no measured deployment latency or provider bill.
- A cheaper predeclared rule inspected the first Mixtral reply and requested an alternate for an unreadable final label or multiple distinct allowed labels. It escalated 105 times. DeepSeek solved 877 with 251,605 estimated tokens, versus 857 with 195,625 for the matched Mixtral alternate and 821 for fixed direct Mixtral. This is a secondary result. [All paired counts and workload totals](choice-observations.json)

## How the answers were checked

We used the two files from the [pinned FusionBench release](https://huggingface.co/datasets/ulab-ai/FusionBench/tree/3ccab4823df6c633891fec42aad74e75495f2f8b). Only ARC-Challenge and OpenBookQA were selected. A question and all its ordered, labelled options must match the original AI2 source after whitespace normalization. All six archived references must agree with the independent answer key. Two transfer questions had ambiguous source matches and were excluded. None overlapped the pilot. The pilot matched 50 questions per official test split. The transfer matched 499 per official training split. These are disjoint from the pilot; the public training questions may have appeared in model training. [ARC source](https://huggingface.co/datasets/allenai/ai2_arc/tree/210d026faf9955653af8916fad021475a3f00453/ARC-Challenge) · [OpenBookQA source](https://huggingface.co/datasets/allenai/openbookqa/tree/388097ea7776314e93a529163e0fea805b8a6454/main)

We read the last parenthesized letter or digit, ignoring case and internal whitespace. A final label outside the question's choices, or a response with no such label, abstains. Each transfer arm differed from the archive's original grading on six or seven responses. We used the separately sourced answer key and explicit option parser for every policy. The selector receives only permitted options, candidate labels, and a multiple-label flag.

## Reproduce

Place the FusionBench partial-test and train files in a cache directory as `partial-test.parquet` and `train.parquet`. Place the six AI2 files under its `official/` subdirectory as `arc_challenge-{test,train,validation}.parquet` and `openbook_qa-{test,train,validation}.parquet`. The source paths, revisions, sizes and SHA-256 hashes are pinned. Replay verifies all eight files and uses Node's built-in modules plus Python and DuckDB. It prints only aggregates. [Official file pins](choice-sources.json)

```sh
uv run --no-project --with duckdb==2.0.1 python choices.py "$CACHE"
uv run --no-project --with duckdb==2.0.1 python -m unittest discover -p test_choices.py
```
