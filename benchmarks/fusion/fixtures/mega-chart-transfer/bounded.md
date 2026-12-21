# How many calls can a numeric panel save at a declared tolerance?

Both three-reader panels previously used 235 calls for 81 chart estimates with exact early exit. Allowing at most 0.005 movement from the full-panel value reduced this to 209 calls for the API pool and 213 for the open pool. Mean native credit changed by −0.071 and −0.008 percentage points respectively. The maximum observed change in any returned value was 0.004 and 0.0049 respectively.

| Maximum permitted change in chart units | GPT / Gemini / Claude calls | Native credit | Qwen / InternVL / LLaVA calls | Native credit |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 235 | 79.539% | 235 | 79.414% |
| 0.001 (primary) | 227 | 79.533% | 229 | 79.429% |
| 0.005 | 209 | 79.468% | 213 | 79.406% |
| 0.01 | 199 | 79.180% | 205 | 79.188% |

The unconditional median uses 243 calls per pool. The strongest fixed readers used 81 calls apiece, scoring 77.20% for Gemini and 77.35% for Qwen. On the previously reserved last 17 questions, the primary band used 45 instead of 48 calls and 49 instead of 51 respectively. Both bounded medians still lost to the strongest fixed reader on that slice.

The benchmark replays the original numeric chart caller and counts each dispatched request. For every row, it also computes the unconditional median from all three recorded responses, checks the actual movement against the chosen bound, and verifies each singleton against its native grade. The report includes the number of changed values, the largest observed movement and grade change, and the results for every band on the full and reserved sets. A midpoint can become more or less accurate. The tolerance controls how much the skipped reader could have moved the estimate.

These five normalized numeric tasks use a clipped score with slope 10, so a 0.001 change in value can change one example's native credit by at most 0.01. Other workloads use different units and scoring rules. The bands were selected before this replay; these archived questions and scalar answers had already been examined. New inference, token counts and latency were not measured. [Model roster, score implementation and baseline](numeric.md)

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/mega-chart-transfer
python3 -B "$fixture/numeric_inputs.py" "$MEGA_CACHE" --fetch | node "$fixture/bounded.mjs"
```
