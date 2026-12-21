# Can a second judge improve a pending action choice?

Across 229 GTA and BFCL rows, routing a missing Qwen3-Coder-Next judgment to Nemotron-49B recovers six correct decisions. A retrospective check of Qwen’s original answers recovers eight without requesting a peer. The peer adds zero correct decisions after that check. The published 7B judge ties the best method on BFCL alone. These results favor a compact, unambiguous decision format before paying for another review.

## Scores

Each cell is the number of correct selections using the publisher’s label. An abstention scores zero. The first two splits were used to assess majority voting. The fallback and rank-endpoint rules were fixed before inspecting GTA or BFCL outcomes. The same-output diagnostic was added after inspecting output structure and aggregate fallback scores on all four splits. It has no untouched replication here.

| Rule | ToolTalk (86) | ToolSandbox (130) | GTA (118) | BFCL (111) | Judgments consulted on GTA + BFCL |
| --- | ---: | ---: | ---: | ---: | ---: |
| First option displayed to Qwen | 44 | 62 | 58 | 55 | 0 |
| Qwen3-Coder-Next | 71 | 99 | 91 | 42 | 229 |
| RRM-7B | 46 | 69 | 60 | 46 | 229 |
| Nemotron-Super-49B-GenRM | 65 | 54 | 52 | 44 | 229 |
| Two-of-three majority | 70 | 73 | 72 | 40 | 562 |
| Qwen, then Nemotron on a missing parsed choice | 74 | 103 | 93 | 46 | 242 |
| Nemotron rank endpoint, otherwise consult Qwen | 74 | 103 | 92 | 46 | 453 |
| Qwen plus same-output final-field diagnostic | 74 | 105 | 95 | 46 | 229 |
| Same-output diagnostic, then Nemotron | 74 | 105 | 95 | 46 | 230 |

Majority starts with Qwen and RRM. Nvidia breaks a disagreement when its vote completes a pair. The rank rule accepts a 1 or 6 immediately and otherwise takes Qwen’s usable decision, retaining Nvidia’s when Qwen has none. Only five of the 229 transfer rows had an endpoint. RRM as a third fallback received zero calls across all four sets.

All 27 missing Qwen picks had nonempty output. In 25, a single literal final member explicitly gave its slot despite the publisher recording no parsed pick. Seventeen of these 25 fields were correct. The diagnostic reads that terminal field only; importing such a permissive parser into a live action workflow would change its input contract. For the two remaining rows, the archived Nvidia pick was wrong in both. An archive parser miss gives no evidence of a live reviewer's explicit abstention.

## Reproduce

Use the original directory structure from the [pinned ToolPRMBench release](https://github.com/David-Li0406/ToolPRMBench/tree/b43164fbb2cd2963e1906a6fe62a86e7ce05973e). The manifest lists the 16 required files, byte lengths, and Git blob IDs. Run from this directory with Python 3.10 or newer.

```sh
python3 -B test_replay.py
python3 -B replay.py /path/to/ToolPRMBench
```

The offline replay verifies every file and every result row against its source, reconstructs the randomized slots, and checks all 1,335 published correctness indicators before scoring. Only opaque candidate IDs reach the selectors. Tests cover order reconstruction, global relabeling and the final-field control. The JSON output includes coverage, wrong answers, paired gains/losses, call counts, rank availability and equal-weight accuracy per distinct history/catalog/action pair.

There are 409 distinct history/catalog/action pairs across 445 rows. ToolSandbox has 33 extra occurrences of such pairs and BFCL has three. The grouping ignores presentation order, annotations and output text. No duplicated pair has conflicting gold labels. Giving each distinct BFCL pair equal weight gives Qwen 36.57%, the peer fallback 40.28% and the same-output diagnostic 40.28%. Cases derived from the same task can remain correlated.

These are existing judgments of two provided actions. Generation, tool execution, live model cost and latency were outside the experiment. The Qwen prompt requests a rationale alongside its chosen action. The release uses model-specific output adapters. Our caller helper uses a one-field decision contract. A fresh repeat of the primary on every case would be needed to separate provider diversity from resampling. [Data card](https://github.com/David-Li0406/ToolPRMBench/blob/b43164fbb2cd2963e1906a6fe62a86e7ce05973e/data/README.md) · [Qwen evaluation adapter](https://github.com/David-Li0406/ToolPRMBench/blob/b43164fbb2cd2963e1906a6fe62a86e7ce05973e/toolprmbench/evaluators/llm_judge.py)
