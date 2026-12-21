# Does the numerical cascade beat both standalone models?

The Qwen-led study observes a blind Llama answer only after the public case fails. Complete the blind pair on the same 80 origins before comparing either collaboration order. Reuse all 80 Qwen seed-37 originals and all 19 Llama seed-113 originals previously acquired. Collect only the remaining 61 Llama originals with identical weights, messages and sampling parameters. Bind the complement to the original sealed journals, regrade both texts using the native grader, and report the overlap separately for each library.

For each direction, call the peer when the first public example fails. Accept a public-passing peer, otherwise retain the lead. Count all dispatched calls. Compare the resulting held and full solves to each model alone, then compute an explicitly retrospective upper bound by choosing either full solution. Count successful alternatives hidden by an incorrect public pass separately from opportunities where neither draw solved the task. All observations reuse the original qualified benchmark cohort. Both directions consume the same two draws per task in the offline comparison. Only the cost of the calls actually dispatched is attributed to each policy.

## Reproduction

From this fixture directory, `node direct-pair.mjs | cmp - direct-pair-results.json` replays all four policies on the committed grades. It checks all 80 Qwen and 19 overlapping Llama grades, answer hashes and usage against the repair study.

With the pinned native environment and all three sealed journals, run `python3 -B direct_pair.py grade "$cache" | cmp - direct-pair-grades.json` for complete native regrading. `direct_pair.py complete "$cache" --acquire` can fill the missing Llama requests on the original sealed repair study. The harness checks request identity when reusing an earlier draw.

### Published single-model baselines

The same pinned DS-1000 release includes one GPT-4o (2024-08-06) and one GPT-4 Turbo (2024-04-09) submission for every task here. Join on the exact source ID and problem metadata, check the native answer format, and run the official postprocessor. The prompts, serving settings, usage and latency of those historical API calls are not matched to the local draws. The direct comparisons measure task outcomes only. Reproduce the original runtime with `python3 -B archive_baselines.py "$cache" | cmp - archive-baselines.json`. Each row includes the digest of the exact upstream answer.

One GPT-4o submission imports SymPy, which the original runtime lacks. The native report preserves its unknown verdict. A supplementary execution on task 348 uses verified pure-Python SymPy 1.14.0 and mpmath 1.3.0 package trees, mounted read-only into the same offline container. Reproduce it with `python3 -B archive_sympy.py "$cache" "$sympy_package_dir" "$mpmath_package_dir" | cmp - archive-sympy.json`. Each argument is the package directory containing its `__init__.py`.

After observing the archival direct totals, we added an exploratory GPT-4o-first replay. Use the direct archived answer, check the first example, and on failure request one independent alternative. Compare Qwen, Llama and the archived Turbo submission with identical triggers. On the dependency-limited task, use the supplementary check for every candidate. Each scenario pays one call per original and one per dispatched peer. There is no recorded same-model GPT-4o repeat or price-matched baseline.
