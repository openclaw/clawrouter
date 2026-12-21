# Does the numerical cascade beat both standalone models?

The Qwen-led study observes a blind Llama answer only after the public case fails. Complete the blind pair on the same 80 origins before comparing either collaboration order. Reuse all 80 Qwen seed-37 originals and all 19 Llama seed-113 originals previously acquired. Collect only the remaining 61 Llama originals with identical weights, messages and sampling parameters. Bind the complement to the original sealed journals, regrade both texts using the native grader, and report the overlap separately for each library.

For each direction, call the peer when the first public example fails. Accept a public-passing peer, otherwise retain the lead. Count all dispatched calls. Compare the resulting held and full solves to each model alone, then compute an explicitly retrospective upper bound by choosing either full solution. Count successful alternatives hidden by an incorrect public pass separately from opportunities where neither draw solved the task. All observations reuse the original qualified benchmark cohort. Both directions consume the same two draws per task in the offline comparison. Only the cost of the calls actually dispatched is attributed to each policy.

## Results

Qwen was the stronger standalone local model. A blind Llama fallback added one complete solve when Qwen started. Reversing the order recovered ten Llama failures, but that cascade still finished nine full solves behind Qwen alone.

| Fixed local draws | NumPy full / 54 | SciPy full / 26 | Full / 80 | Calls | Summed local seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen alone | 34 | 10 | 44 | 80 | 191.8 |
| Llama alone | 18 | 7 | 25 | 80 | 2,665.3 |
| Qwen then blind Llama | 35 | 10 | 45 | 99 | 907.8 |
| Llama then blind Qwen | 27 | 8 | 35 | 115 | 2,769.2 |

Of the three complete Llama solutions to Qwen failures, the public check exposed one and hid two. In the reverse direction, it exposed ten of the 22 complete Qwen alternatives. Even a selector with access to all held verdicts could only solve 47 by choosing between the two original draws. Giving Llama the failed Qwen draft and public counterexample generated new answers and reached 48 in the [matched repair study](README.md). The new complement required 61 local calls, 20,823 prompt tokens and 7,144 output tokens. All 19 overlapping blind Llama records matched the original study.

### Stronger lead on the same tasks

| Policy | NumPy full / 54 | SciPy full / 26 | Full / 80 | Calls represented |
| --- | ---: | ---: | ---: | ---: |
| Archived GPT-4 Turbo alone | 36 | 11 | 47 | 80 |
| Archived GPT-4o alone | 39 | 18 | 57 | 80 |
| GPT-4o then blind Qwen | 41 | 18 | 59 | 100 |
| GPT-4o then blind Llama | 39 | 18 | 57 | 100 |
| GPT-4o then archived GPT-4 Turbo | 42 | 18 | 60 | 100 |

Qwen recovered NumPy tasks 406 and 484. Turbo recovered 371, 446 and 348. Llama supplied zero accepted full rescues. All three policies made a second call on the same 20 public failures. Neither the held nor the full score decreased on any accepted handoff. The checked-text caller reproduced both local-fallback policies across 160 task/configuration pairs, including all 40 dispatched gateway bodies. For the two archived direct baselines, the task-348 supplemental execution resolves the base environment's missing SymPy dependency: GPT-4o and Llama both fail, and Turbo passes.

The GPT-4o-first policies were added after inspecting aggregate direct performance. They reuse historical submissions and simulated dispatch over recorded responses. These results support testing a strong lead with a checked fallback on an independent workload. They do not measure the cost or quality of a new hosted frontier run.

## Reproduction

From this fixture directory, `node direct-pair.mjs | cmp - direct-pair-results.json` replays both local model orders, the standalone models and the exploratory GPT-4o routes on the committed grades. It checks all 80 Qwen and 19 overlapping Llama grades, answer hashes and usage against the repair study.

With the pinned native environment and all three sealed journals, run `python3 -B direct_pair.py grade "$cache" | cmp - direct-pair-grades.json` for complete native regrading. `direct_pair.py complete "$cache" --acquire` can fill the missing Llama requests on the original sealed repair study. The harness checks request identity when reusing an earlier draw.

### Published single-model baselines

The same pinned DS-1000 release includes one GPT-4o (2024-08-06) and one GPT-4 Turbo (2024-04-09) submission for every task here. Join on the exact source ID and problem metadata, check the native answer format, and run the official postprocessor. The prompts, serving settings, usage and latency of those historical API calls are not matched to the local draws. The direct comparisons measure task outcomes only. Reproduce the original runtime with `python3 -B archive_baselines.py "$cache" | cmp - archive-baselines.json`. Each row includes the digest of the exact upstream answer.

The GPT-4o and Llama submissions for task 348 both import SymPy, which the base runtime lacks. The supplemental artifact preserves the base runtime's unknown verdicts for both. A supplementary execution on task 348 uses verified pure-Python SymPy 1.14.0 and mpmath 1.3.0 package trees, mounted read-only into the same offline container. Reproduce it with `python3 -B archive_sympy.py "$cache" "$sympy_package_dir" "$mpmath_package_dir" | cmp - archive-sympy.json`. Each argument is the package directory containing its `__init__.py`. The direct pair reuses this separately reproducible native result and checks both local answer hashes. All other tasks use the original environment.

After observing the archival direct totals, we added an exploratory GPT-4o-first replay. Use the direct archived answer, check the first example, and on failure request one independent alternative. Compare Qwen, Llama and the archived Turbo submission with identical triggers. On the dependency-limited task, use the supplementary check for every candidate. Each scenario pays one call per original and one per dispatched peer. There is no recorded same-model GPT-4o repeat or price-matched baseline.

The archived-lead caller replay runs with `python3 -B archive_cli.py "$cache" | cmp - direct-pair-cli.json`. Each saved answer is the original GPT-4o text from the release. Requests to the Qwen and Llama peer use native local response bodies and recorded usage in a gateway stand-in.
