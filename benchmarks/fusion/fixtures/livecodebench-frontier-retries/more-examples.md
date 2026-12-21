# Does checking more examples improve the handoff?

Hold the ten existing GPT-4o and Claude programs per problem fixed. Keep two panels separate: the 40 LeetCode tasks from the [first-example study](README.md) and 40 disjoint tasks selected by title and the presence of at least two runnable examples in the same pinned archives. The latter involve strings, lists, arrays, or collections. Freeze the following IDs before reading their official grades or grading their programs:

```
2791 2808 2810 2844 2845 2849 2850 2857 2867 2876 2878 2879 2891 2893 2915 2916 2919 2952 2955 2979 3151 3154 3163 3164 3166 3171 3176 3195 3207 3209 3211 3213 3219 3220 3221 3223 3225 3227 3242 3262
```

Compare first-example selection with checking all statement examples. Use the original ordered input arguments, allow unordered output where the task explicitly permits it and retain each example's pass bit. Keep an anchor when all its examples pass. A candidate must fix at least one failing example and preserve every passing example. Score the official full-suite label only after selection. Compare direct, same-family and mixed retries in both directions for both verifiers. Report the actual mean logical calls and the difference between mixed and same-family success for the same trigger. At the all-example trigger, also keep the first-example-only acceptance rule as an equal-dispatch control. A uniform extra dispatch of the first-example policy would discard additions whenever the original passed that example. The extra model draws are archived. Test execution is local.

The primary comparison is the GPT anchor switching to Claude versus repeating GPT using all examples on the disjoint panel. Secondary comparisons measure whether testing more examples improves the full-suite result, how often additional dispatch actually changes an answer, and whether the mixed route beats direct Claude or a Claude retry. Use per-task probabilities; the overlapping draw pairs share anchors. This protocol makes no production price or latency claim.

For a second budget control, thin all-example retries uniformly to the observed mean retry rate of the first-example policy on each panel and anchor. Use the exact expectation of this randomization. This requires only public-trigger counts. Its call rate matches in expectation. Score this control before comparing the result to spending extra calls.

## Measured outcomes

| Panel and anchor | Direct | First check, same / mixed | All checks, same / mixed | Calls, first / all | Mixed, all checks at first-check budget |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original 40, GPT | 77.75% | 79.89 / 86.40% | 80.56 / 87.40% | 1.1075 / 1.1275 | 85.89% |
| Original 40, Claude | 89.50% | 90.06 / 90.08% | 90.28 / 90.43% | 1.0100 / 1.0250 | 89.87% |
| Disjoint 40, GPT | 59.25% | 60.36 / 71.25% | 60.81 / 76.45% | 1.2050 / 1.2975 | 71.10% |
| Disjoint 40, Claude | 85.50% | 86.69 / 86.25% | 86.69 / 86.25% | 1.0900 / 1.1000 | 86.18% |

On the disjoint panel, invoking Claude when GPT failed a public example beat a GPT retry by 15.64 percentage points at the same call rate. Ten tasks favored switching, two favored repeating and 28 tied. Direct Claude scored 85.50%. For a Claude anchor the best measured policy here was a same-checkpoint retry. The opposite directions provide materially different returns.

Checking more examples reduced GPT's undetected full-suite failures on the disjoint panel from 81 to 44 of 400 draws. Claude's fell from 22 to 18. No officially correct answer failed a local public check on either panel. The newly detected failures exposed more worthwhile GPT-to-Claude retries, giving 5.20 additional points at 0.0925 additional calls per task. Uniformly thinning the richer policy back to the first-example retry budget scored 71.10% versus 71.25% with the first example. The data support paying for additional detected failures when that tradeoff is acceptable. They give no equal-budget advantage for that thinning rule. A control that dispatches the same additional calls but still selects by the first example reproduces the first-example selections exactly.

There are 1,600 original positions and 3,800 draw-by-example statuses across 190 statement examples. The official suite verdict is upstream. The local grader re-executes public examples only, in the same qualified environment as the initial study. Reusing the two immutable prefixes and dependency directory from the [first study](README.md):

```sh
python3 -B grade_examples.py "$cache" | cmp - example-observations.jsonl
node --test replay.test.mjs example-replay.test.mjs
node example-replay.mjs | cmp - example-results.json
```
