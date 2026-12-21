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

## Put the strongest fixed response in the panel

The pilot's strongest individual candidate was Palmyra with the reasoning prompt. The first panel used Palmyra's direct response. We kept Mixtral direct as the first vote and reasoning-prompted DeepSeek as the adjudicator, then replaced the second vote with the stronger Palmyra view. All evaluations below ran the CLI's public `plan` and `apply` commands with `--tie-break third`. The two science workloads motivated the substitution. Their results are exploratory for this comparison.

| Dataset | Upgraded panel | Original panel | Fixed Palmyra, reasoning prompt | Upgraded staged calls | Upgraded estimated tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original pilot | 97/100 | 98/100 | 95/100 | 213 | 78,699 |
| Original transfer | 931/998 | 920/998 | 922/998 | 2,166 | 816,684 |
| New humanities and social-science questions | 14/14 | 14/14 | 13/14 | 33 | 16,741 |

The upgraded panel gained 25 questions and lost 16 relative to the strongest fixed arm on the 998-question transfer (paired p = 0.21). It used 308,467 extra estimated tokens and 1,168 extra calls. Against the original panel it gained 19 and lost eight (p = 0.052), using 46 fewer calls but 334,460 more estimated tokens. On precisely the same 170 escalations, substituting Mixtral's second view for DeepSeek reduced the result to 886/998: 62 rescues and 17 losses favored DeepSeek. All 931 successful staged answers were also successful with all three votes on every task; every individual output was identical.

We froze the replacement and the comparison arms before reading candidate answers on the new MMLU cohort. It accepted 14 exact question-and-ordered-option matches in eight of 19 preselected humanities and social-science subjects, all from the original MMLU test split. The other 36 questions from the FusionBench partial-test shard and all 500 from its train shard had no match in the selected official subjects and splits. Both panels solved the same 14. This small transfer provides limited evidence about any gain over the original panel. All raw responses remained in the source cache. [Complete paired results](strong-member-observations.json) · [Official MMLU source](https://huggingface.co/datasets/cais/mmlu/tree/c30699e8356da336a370243923dbaf21066bb9fe/all)

Use the same cache as the first study. Add the official MMLU `all` dev, test and validation Parquet files as `official/mmlu-dev.parquet`, `official/mmlu-test.parquet` and `official/mmlu-validation.parquet`. The replay verifies their hashes and filters the requested subjects before reading candidate responses. Each CLI run creates temporary files with IDs and parsed choices and removes them when finished.

```sh
uv run --no-project --with duckdb==2.0.1 python strong_member.py "$CACHE"
```

The [deferred-response study](DEFERRED.md) measures what happens when Palmyra's reasoning prompt is purchased only on a disagreement.

The [agreement audit](AGREEMENTS.md) tests which initially agreeing free-text answers benefit from a second look.
