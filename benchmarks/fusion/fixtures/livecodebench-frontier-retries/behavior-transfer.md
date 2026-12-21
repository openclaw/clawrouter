# Prospective transfer of executable agreement

Freeze a new panel of 32 LeetCode questions from the same immutable submission archives. These tasks are disjoint from the six-task pilot, 40 calibration tasks and 40 previously graded transfer tasks. Selection used task titles, argument constraints and the ability to parse published examples from all three archives. No behavior signatures or official success rates for this panel were inspected during selection.

```
2999 3000 3018 3019 3032 3034 3044 3045 3046 3055 3081 3226 3228 3230 3231 3233 3235 3236 3245 3251 3252 3263 3265 3267 3269 3292 3297 3298 3306 3309 3311 3312
```

Use the fixed three-position policies, abstention rules, public-example and type checks, exact ordered draw inventory, same-checkpoint controls and shipped agreement fallback from the [original protocol](behavior-vote.md). Build 24 legal unlabeled inputs per task, preserving the input domain when it requires unique elements, even length, sortedness, paired lists, valid indices or a bounded alphabet. Commit these generators before grading. Compare mixed R1/Claude/R1 with R1/R1/R1 as the primary endpoint. Report both versus direct R1. Separately compare the GPT-first policies. Charge three scheduled calls and the observable mean if the tiebreaker is skipped. Use upstream full-suite verdicts only after selecting each artifact. Report all outcomes even if earlier gains disappear.

## Replication outcome

| Anchor / second / third | Direct | Quorum | Calls with early stop | Shipped fallback | Shipped calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| R1 / R1 / R1 | 93.125% | 93.663% | 2.032 | 93.663% | 2.032 |
| R1 / Claude / R1 | 93.125% | 94.160% | 2.024 | 94.160% | 2.121 |
| GPT / GPT / GPT | 62.500% | 64.436% | 2.041 | 64.436% | 2.041 |
| GPT / Claude / R1 | 62.500% | 85.031% | 2.240 | 89.688% | 2.081 |
| GPT / R1 / R1 | 62.500% | 88.653% | 2.291 | 88.882% | 2.034 |

R1/Claude/R1 added 1.035 percentage points to direct R1. The mixed vote beat the same-checkpoint vote by 0.497 points on this panel; one task favored the mixed policy, one favored repeating and 30 tied. On the earlier 40 tasks the corresponding mixed-versus-repeat difference was -0.043 points. The direction of that small contrast did not replicate. Both R1 votes outperformed direct R1 on both panels. At the same scheduled three draws the corroborated mixed policy matched the shipped fallback's expected full-suite score and used 0.097 fewer logical calls per task with early stopping on this replication. Direct R1 still uses one call per task.

Of the 320 draws per model, all 24 probe results were available for 316 GPT, 319 Claude and 319 R1 programs. Requiring every statement example to pass left 233, 284 and 315 eligible, respectively. The registered 32 tasks contain 83 published examples. GPT-first portfolios continued to favor the shipped fallback. Do not generalize the R1-first handoff to a weak incumbent.

```sh
python3 -B grade_examples.py "$cache" --confirmation | cmp - confirmation-grades.jsonl
python3 -B behavior.py "$cache" --confirmation | cmp - confirmation-signatures.jsonl
node behavior-replay.mjs --confirmation | cmp - confirmation-results.json
```
