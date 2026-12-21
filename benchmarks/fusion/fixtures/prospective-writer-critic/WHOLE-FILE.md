# Does a second model provide a better repair plan?

Use the same three pinned modules, public change briefs and worked examples. The range and anchor studies had multiple capped or unusable edits. This follow-up tests complete source return and a larger generation allowance together. Compare [Aider's architect/editor experiment](https://aider.chat/2024/09/26/architect.html). This design was chosen after seeing the edit-format failures.

Each family independently proposes a concise repair plan and independently writes a complete JavaScript module. Both planners see identical inputs. Cross the two saved plans with both editors. Thus each editor has three arms on every task: direct, same-family plan and other-family plan. The four two-call arms share the plan when appropriate but count all logical input and output tokens. At most 24 distinct local calls. Both quantized models, seed 37, temperature zero and 8,192-token context are fixed. Use 256 output tokens per plan and 2,048 per module. A planner response that hits the cap is discarded; mark missing advice explicitly. A capped module is a failed submission. Strip at most one enclosing JavaScript fence. No retries, repair samples or agent access to grades.

Use the unchanged upstream suite, public, feedback and transfer panels. A solve requires all four groups to pass. Report the untouched parent and every arm, including output limits, input and output tokens and executability. Compare the two-call cross-family arms to both single-family two-call arms and direct editors. A replicated fusion gain requires one fixed cross-family policy to solve two repositories beyond both same-family policies without losing a solve. Report any narrower gain as such. These three related packages are an exploratory panel reused from an earlier study.

### Acquisition amendment

The original client returned a read timeout on the first direct Llama round-to request after 180 seconds, with no answer or usage receipt. The journal contains seven finished requests and one unpaired start. Its frozen digest is recorded in the runner. Keep all eight original dispositions, count this direct submission as unavailable, and leave its usage unknown. The remaining four never-started initial calls and all planned calls use a 600-second transport deadline at the original token cap. The partial journal stays untouched and its request is never redrawn. Both two-call controls and both cross-family workflows remain available for comparison because none uses that direct response. Timing and cost comparisons involving the timed-out path are incomplete.

After inspecting available direct-draft grades, add a secondary preservation check on the 108 previously frozen supplemental inputs from the primary study. Apply it to every whole-file output, including unavailable responses. These checks never enter selection or the registered definition of a full solve.

### Deliver the bounded planner text to Qwen

All six planners reached 256 output tokens and none produced an end-of-turn response. The registered policy discarded each and used the missing-plan marker. Identical prompts consequently collapse each editor's two planned arms into a single actual request per task. Those arms measure the missing-plan fallback. They cannot compare real advice from the two families.

Before inspecting planned-editor scores, register a separate six-request correction. Keep Qwen as the editor on all three repositories, using each already-recorded planner's nonempty assistant content verbatim with a fixed note that generation ended at the limit. No planner redraw. All other request fields and the complete-module scoring rule stay the same. Compare the two live-advice arms to one another, the recorded missing-plan Qwen edit, and direct Qwen and Llama. Qwen is a single fixed editor with no complete direct wins on this panel; this secondary comparison cannot identify the effect for Llama as editor. Count a mixed-policy signal only when it solves at least two tasks beyond same-family advice with no lost solve. Record any smaller result. Final modules that reach their cap still fail. No extra model or resource.
## Results

| Planner → editor | Complete / 3 | Executed / 3 | Public / 9 | Feedback / 174 | Transfer / 174 | Upstream / 36 | Input tokens | Output tokens | Serial request seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct llama | 1 | 2 | 5 | 84 | 84 | 18 | unknown | unknown | unknown |
| Direct qwen | 0 | 2 | 3 | 48 | 44 | 16 | 2,226 | 3,048 | 50.9 |
| llama → llama | 1 | 3 | 7 | 146 | 140 | 24 | 4,357 | 2,604 | 545.0 |
| llama → qwen | 0 | 3 | 5 | 120 | 110 | 29 | 4,430 | 3,452 | 231.0 |
| qwen → llama | 1 | 3 | 7 | 146 | 140 | 24 | 4,430 | 2,604 | 407.4 |
| qwen → qwen | 0 | 3 | 5 | 120 | 110 | 29 | 4,503 | 3,452 | 93.5 |

| Task | Complete policies | Highest upstream score |
| --- | --- | ---: |
| indent-string | None | 14 / 15 |
| parse-ms | direct-llama, llama-to-llama, qwen-to-llama | 5 / 5 |
| round-to | None | 13 / 16 |

18 distinct requests were attempted. 6 planners returned no complete advice. 1 module response ended at the output cap. One direct request timed out before returning usage.

All six planners reached the cap. On each task both planner families give a particular editor byte-identical missing-plan requests. Those rows therefore contain identical edits, while their logical token and timing totals differ because the planner calls differ. The six policies total 30 logical calls across the three tasks. Reusing planner calls gives a schedule of six plans, six independent drafts and twelve planned edits. Deduplicating the identical missing-plan editor requests reduces this to eighteen distinct attempts. Seventeen returned native usage. Serial request seconds sum individual local runtimes, including model loading, for each policy across all three repairs.

Direct Llama solved parse-ms, passing all five upstream cases and the 24 supplemental BigInt probes. It is the same task solved by both Llama missing-plan arms. Direct Qwen solved zero. The edit-format/cap change produced a valid candidate on a panel where the earlier 24 patch submissions contained none. The earlier and later trials change representation, output allowance and prompt together. The single-model repair does not establish an advantage from model fusion.

## Reproduce

Use the public [source deltas and request records](whole-file-results.json) and the same nine checksum-pinned sources as the primary experiment. Run from this directory.

```sh
python3 -B whole_file.py verify "$cache" | diff - whole-file-scores.json
python3 -B whole_file.py supplemental "$cache" | diff - whole-file-supplemental.json
python3 -B -m unittest -q test_whole_file
```

The private acquisition journals also support byte-for-byte native replay with `python3 -B whole_file.py replay "$cache"`. The bounded-advice correction uses the same checked sources. Its paired outcomes follow below.
## Scores with actual planner text

| Planner → Qwen editor | Solves / 3 | Public / 9 | Feedback / 174 | Transfer / 174 | Upstream / 36 | Supplemental / 108 | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| llama → qwen | 0 | 4 | 58 | 54 | 13 | 52 | 5,240 | 3,005 |
| qwen → qwen | 0 | 7 | 126 | 122 | 24 | 100 | 5,305 | 3,471 |

indent-string complete repairs: none.

parse-ms complete repairs: none.

round-to complete repairs: none.

Each planner delivered 256 tokens of actual bounded text to Qwen; the six fresh editor requests completed the registered comparison. Neither planner family supplied a full fix. With Qwen's own plan the editor passed 122/174 transfer checks and 24/36 upstream cases. With Llama's plan it passed 54/174 and 13/36. The missing-plan Qwen baseline scored 110/174 and 29/36. Better transfer and fewer upstream passes on the same-family arm illustrate why neither score alone establishes a working repair.

[Public records](bounded-advice-results.json) bind the planner responses, editor requests and resulting deltas to their digests. [Paired grades](bounded-advice-scores.json) include all three tasks. Regrading uses the pinned source cache; native replay additionally requires the sealed local journals.

```sh
python3 -B bounded_advice.py verify "$cache" | diff - bounded-advice-scores.json
python3 -B bounded_advice.py replay "$cache" | diff - bounded-advice-results.json
```
