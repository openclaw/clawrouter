# Can actual public counterexamples fix the remaining ticks defect?

All four blind whole-file drafts missed the small-count tick repair in the [three-issue trial](README.md). This follow-up deliberately targets that known failure. Freeze six new requests before opening revisions. Start once with the pinned original, once with the first Llama draft and once with the first Qwen draft. Run the five previously published contract probes against each starting file. Return both editors the exact current source, the probe text and its observed and expected values. Hide the original author. Give both editors the same instructions, 2,048 generated tokens, 8,192 context, temperature 0.35 and seed 113. Direct-from-parent with feedback costs one logical model call; revising a previous writer costs two.

Grade all six raw revisions, original, upstream fix and the four blind controls. A complete repair must pass five public checks, 11 upstream test groups and 84 new transfer inputs. Use three ranges (3,172), (11,269), (31,308), scaled by 0.01 or 10, both directions and counts 0.25, 0.5, 0.75, 1, 1.25, 2 and 7. Compare default ticks, ascending tickIncrement and signed tickStep jointly with the pinned upstream fix on each input. Only the public checks enter the editor prompts. Compare revising the same family, revising the other family and skipping the first writer entirely. This single selected issue can establish recoverability, with replication required for a general routing claim.

The transfer grader records per-export pass counts and the indices of failed joint inputs, with the enumeration in tick_report.py. A thrown named helper is recorded independently of successful sibling exports. A failed bounded process is retried in smaller input batches so an isolated slow case cannot erase unrelated verdicts. This is deterministic test execution only; model requests are never retried by the grader.

A [controlled study of code execution in program repair](https://doi.org/10.1145/3832113) found a small, statistically inconclusive aggregate resolve-rate difference between prohibited and unrestricted execution in its commercial-agent experiments. Here the targeted question is whether providing observed public values changes the outcome on one known failure.

Compared with the earlier blind drafts, this intervention changes the instructions and supplies assertion text, expected values and observed values together. The temperature and seed match the earlier second draw. Only comparisons within this six-cell crossover hold the instruction template and decoding settings fixed. Acquisitions were grouped by editor family; summed native durations describe the recorded calls, not end-to-end latency after model switching.

## Observed outcome

All six revisions returned complete source. None repaired the defect. Each delivered 2/5 public checks and 56/84 joint transfer cases. Each export individually matched 56/84. The unchanged module had the same public and transfer results and passed 10/11 upstream groups. The upstream fix passed 5/5, 11/11 and 84/84. All four blind drafts also scored 56/84 jointly; the second Qwen draw improved default ticks to 72/84 but both named helpers remained at 56/84.

| Starting source | Editor | Upstream groups / 11 | Logical calls | Input / output tokens |
| --- | --- | ---: | ---: | ---: |
| Original | Llama | 9 | 1 | 951 / 854 |
| Original | Qwen | 10 | 1 | 993 / 974 |
| Llama draft | Llama | 9 | 2 | 1,866 / 1,662 |
| Llama draft | Qwen | 10 | 2 | 1,908 / 1,905 |
| Qwen draft | Llama | 10 | 2 | 2,207 / 2,333 |
| Qwen draft | Qwen | 10 | 2 | 2,249 / 2,264 |

The six distinct new calls used 7,408 input and 5,982 output tokens. The table also charges each non-original arm for its previous writer. The single-family and cross-family edits all repeated the same public mistakes: empty tick arrays instead of [200] and [0.2], an increment of 500 instead of 200, and a signed step of -500 instead of -200. In the original-to-Qwen edit the proposed fallback runs only on a zero or nonfinite increment. The observed 500 is finite, so execution skips that change. This explains that specific edit. It does not attribute a common implementation to the other five submissions. The concrete observations exposed the defect to every editor but yielded no behavioral recovery on this selected issue.

The [normalized source deltas and usage](tick-feedback-results.json) and [per-export outcomes](tick-feedback-scores.json) are sufficient to regrade. Run from this directory after filling the pinned source cache as in the [base study](README.md). The journal replay requires the original sealed local receipts.

```sh
python3 -B tick_report.py "$cache" | diff - tick-feedback-scores.json
python3 -B tick_feedback.py replay "$cache" | diff - tick-feedback-results.json
python3 -B -m unittest -q test_replay test_tick_feedback
```
