# Which passing 671B answers merit another model call?

The [four-model study](large-partners.md) found that all 400 DeepSeek-R1-0528 answers on the disjoint panel passed every public example. Fourteen failed the official suite. A [later comparison](behavior-transfer.md) checked every answer with other models. Can a property of the actual R1 submission identify which answers merit that expense?

Freeze this rule before collecting branch measurements. Instrument each explicit Python `if` statement in the pinned R1 submission and run the published examples. Include nested `if` and `elif`; exclude short-circuit expressions, comprehensions, ternaries and loops. Compute the fraction of the two possible outcomes per statement that never occurred. A program with no such statements has risk zero. A missing trace or any public failure requests review. On the original 40 calibration problems, take the nearest-rank 75th percentile of the numerical risks without looking at official test outcomes. Trigger on positive risk at or above that frozen cutoff. Compare the instrumented example outcomes to the existing uninstrumented observations.

Apply the same cutoff independently to the previous 40-task transfer and 32-task confirmation panels. Start with one R1 program. On a trigger, compare corroboration by Claude 3.5 Sonnet plus another distinct R1 draw against two other distinct R1 draws. Retain the incumbent unless the second and third agree on all 24 recorded unlabeled probe outputs and are eligible on the public examples. Use the [existing quorum decision](behavior-vote.md), charge three scheduled calls on a trigger and one otherwise. Also report how many calls its normal early-stop implementation would use. Compare coverage to random selection with the identical expected number of triggers within **each** problem, direct R1 and unconditional checking. Enumerate all legal draw positions and give each problem equal weight. Report official full-suite success, corrected and spoiled draws, and gated failure recall. No paid inference, private test traces, token prices or latency estimates. The panels and their aggregate outcomes were previously studied. This new gate is evaluated on archived submissions.

## Observed full-suite performance

Calibration on 400 passing R1 draws set the threshold at 15% unexercised decision outcomes. Every instrumented public-example status matched its archived counterpart across 1,120 R1 draws. No trace was missing. The 40-task transfer flagged 93 of 400 draws, including six of 14 official failures. Confirmation flagged 77 of 320, including eight of 22 failures. The per-task random comparison holds fixed the extent to which harder tasks get reviewed more often.

| Panel / corroboration | Direct | Coverage gate | Matched random | Always review | Scheduled calls, gated | Early calls, gated |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 40 problems, R1 + R1 | 96.500% | 96.840% | 96.656% | 96.965% | 1.4650 | 1.2461 |
| 40 problems, Claude + R1 | 96.500% | 96.889% | 96.656% | 96.922% | 1.4650 | 1.2457 |
| 32 problems, R1 + R1 | 93.125% | 93.611% | 93.497% | 93.663% | 1.4812 | 1.2608 |
| 32 problems, Claude + R1 | 93.125% | 93.743% | 93.695% | 94.160% | 1.4812 | 1.2525 |

On the mixed route, coverage beat uniform review within the same problem by 0.233 and 0.048 percentage points on the two panels. Repeating R1 with the same gate beat uniform review by 0.185 and 0.115 points. The gain over a matched review budget is small. Three-call unconditional review still scored higher on both panels. In actual sequential dispatch, early-stop costs also depend on the draws that were selected. The full report includes corrected and spoiled mass, early calls for every policy and paired per-problem differences. No production default or latency claim follows from this archive.

## Reproduce

Use the checksum-pinned LiveCodeBench source prefixes, sortedcontainers cache and Python image from the [four-checkpoint study](large-partners.md). Native collection uses the R1 program and published statement examples. It never passes official verdicts to the instrumented program. Node replays the result with the archived Claude and R1 behavior signatures.

```sh
for panel in original disjoint confirmation; do
  python3 -B branch_coverage.py "$panel" "$cache" | cmp - "branch-$panel.json"
done
node branch-replay.mjs | cmp - branch-results.json
```
