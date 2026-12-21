# Can color conservation choose a second frontier answer?

Use the two pinned [ARC Prize model submissions](https://huggingface.co/datasets/arcprize/arc_agi_v2_public_eval/tree/026789c1c12a4c34580a32e84dcaf5630d7e8f31) and the [120 public ARC-AGI-2 evaluation tasks](https://github.com/arcprize/ARC-AGI-2/tree/f3283f727488ad98fe575ea6a5ac981e4a188e49/data/evaluation). The earlier [three-model replay](README.md) measured shape and palette checks. Register this extension before calculating its scores. Some of these published outputs have already been studied.

For each color, count its occurrences in every demonstration input and output. Infer conservation only when the input count takes at least two different **positive** values and every demonstration preserves that color's input count exactly. Apply the rule to a test input only for inferred colors present there. A structurally valid fallback must satisfy the existing shape and palette checks and every applicable conservation rule. A puzzle can exhibit this pattern by coincidence.

Compare GPT-5.4 Pro xhigh attempt 1 with GPT attempt 2 and with Claude Opus 4.8 high attempt 1. Report each as a standalone baseline. The primary policy dispatches a second answer only when at least one color is eligible on this query and the first answer violates conservation or is not a valid grid. Keep the original if the alternate fails validation. Also replay the earlier structural gate alone and its conjunction with conservation, with identical anchor and second-attempt identities in all arms. The upper bound is acceptance by an outcome oracle among the same two proposals. Outcomes and peer answers are invisible when deciding whether to dispatch.

Use the intersection of submitted files. Keep absent or null attempts as unavailable, separate from the all-four-attempts-returned cohort. Display the eligible-board subset separately, and report denominators, switches, rescues, harms and within-puzzle mean exact-board accuracy. A mixed advantage requires beating both the matched GPT retry and standalone baselines on fully returned files. Count logical board-level decisions. Publish archive spend only if individual dispatch units and price provenance can be established. No new provider requests occur in this experiment.

## Observed results

The common files contain 107 puzzles and 146 boards. All four submissions supplied answers on 102 puzzles and 138 boards. Within this complete cohort, 46 puzzles and 63 boards had an eligible color. The archive directory names identify the model configurations. GPT's per-attempt metadata uses the provider identifier `galapagos-pro-alpha`.

| Complete 138 boards | Exact boards | Puzzle-balanced accuracy | Extra board reads | Rescues / harms vs first GPT |
| --- | ---: | ---: | ---: | ---: |
| First GPT | 121 | 88.07% | 0 | 0 / 0 |
| Second GPT alone | 126 | 90.36% | 0 | 7 / 2 |
| First Claude alone | 100 | 73.86% | 0 | 5 / 26 |
| Count gate to second GPT | 121 | 88.07% | 17 | 0 / 0 |
| Count gate to Claude | 119 | 87.09% | 17 | 0 / 2 |
| If always able to choose the correct GPT draw | 128 | 92.32% | 138 | 7 / 0 |
| If always able to choose the correct GPT or Claude draw | 126 | 91.99% | 138 | 5 / 0 |

The structural gate alone changed zero deliveries. Adding structural failures to the count trigger used 19 extra reads and delivered the same answers as the count trigger alone. On all common files, count-to-Claude delivered 126/146 versus 128/146 for the first GPT or count-to-GPT. The direction survives restricting to complete submissions.

After scoring, we checked whether the inferred rule itself held on the labeled query. The official answer violated conservation on **17 of the 63 eligible complete boards**. Sixteen of the 17 count triggers fired on an already-correct GPT answer. Claude held five answers that could rescue GPT. Four occurred outside the trigger, and the fifth failed the acceptance check. On the two boards where the policy switched, both replacements were wrong. Model complementarity existed here. The selected trigger pointed toward correct answers, and the acceptance rule prevented the only reachable rescue. Reject this gate for deployment. These historical model draws share some previously studied tasks and do not establish a live cost or latency comparison.

Rebuild with no model calls from the two model directories and tasks directory described in [the archive instructions](README.md). The report includes the digest of the sorted map from source-relative paths to their SHA-256 hashes.

```sh
python3 -B color_conservation.py "$cache" | diff - color-results.json
python3 -B -m unittest -q test_color_conservation test_replay
```
