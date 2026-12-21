# Does a different frontier model beat a retry?

[Post-release comparison on March 2025 tasks](post-release.md) compares GPT-4o and Claude 3.5 against repeat draws on all 27 tasks, and DeepSeek-V3 on the 11 with executable submissions.

[LiveCodeBench](https://github.com/LiveCodeBench/submissions/tree/6ca212e9c2039373f6e5069d37ffa9db66e23736) published ten Python programs per problem at temperature 0.2 for GPT-4o-2024-08-06 and Claude 3.5 Sonnet-20241022. These program-level records allow equal-call comparisons against both same-checkpoint retries. The official full-test verdict is the endpoint. The only signal for routing is a separately executed example from the problem statement.

## Frozen comparison

Use six exploratory tasks (1873_A, 1873_B, 1873_D, 1899_C, 2727, 2728). Separately use 40 LeetCode tasks on basic strings, arrays and collections, selected by title from the pinned submission prefixes before inspecting their verdicts:

```
2755 2756 2777 2779 2785 2786 2800 2816 2817 2819 2825 2828 2832 2833 2834 2839 2847 2854 2855 2856 2866 2868 2869 2870 2872 2877 2881 2884 2886 2887 2888 2892 2902 2917 2920 2954 2977 3150 3194 3206
```

Test each extracted program on the first published example. Execute the Codeforces stdin example as one batch and the LeetCode method with the published arguments. Keep the first answer on a pass. On failure, use the second answer only if it passes that same example. No model sees a judge verdict or writes a new answer in this replay.

For each anchor model, measure the direct, same-model and cross-model policies on the same anchors. Average over all 90 ordered pairs of distinct draw indices within a model and 100 ordered pairs across models per problem. Count a second logical call even if its example fails. Weight problems equally. Report both directions, the strongest fixed model and same-model retry, task-level gains and losses, and how often the public example accepts a program the official judge rejected. Draw pairs share tasks and draws. The task is the unit of comparison. Token use, billed cost and production latency are unavailable.

The two 4 MiB source prefixes are enough for both panels. The archived code and model outputs remain in the operator's cache. The published observations should permit offline routing replay, and the pinned sources should reproduce the example checks.

## What happened

| Anchor and policy | Six-task pilot | 40-task transfer | Transfer calls per task |
| --- | ---: | ---: | ---: |
| GPT-4o direct | 55.00% | 77.75% | 1.0000 |
| GPT-4o then GPT-4o | 58.89% | 79.89% | 1.1075 |
| GPT-4o then Claude | 95.00% | 86.40% | 1.1075 |
| Claude direct | 95.00% | 89.50% | 1.0000 |
| Claude then Claude | 98.89% | 90.06% | 1.0100 |
| Claude then GPT-4o | 95.00% | 90.08% | 1.0100 |

The GPT anchor's cross-provider advantage over its own retry was 6.51 percentage points on transfer. Its per-task acceptance probability rose on six problems and fell on three; 31 tied. The strongest fixed model was Claude. Starting with it, switching the retry provider changed the result by just 0.019 percentage points relative to repeating Claude. Use the named checkpoint and direction when interpreting this result.

On transfer, the first example passed 46 of 89 officially rejected GPT draws and 38 of 42 rejected Claude draws. It rejected zero officially successful draws. This left a gap from the mixed pair's 93.45% hindsight ceiling in either direction. The ceiling uses the official label to pick winners; the implemented selector cannot use this information. These are archived checkpoints, selected programming tasks and expected pass rates over recorded draws. The source has no bills or token receipts.

## Reproduce

From this directory, replay the observed example statuses through the shipped public-check selector. The output reproduces `results.json`:

```sh
node --test replay.test.mjs
node replay.mjs
```

To reproduce the local example executions, point `cache` at a persistent directory. The first command fetches the two checksum-pinned byte ranges when absent. The Python package is used by some submitted programs. The grader validates its four source hashes and runs in the pinned Python container (the image must already be present). Its network is disabled. It evaluates each distinct program once per problem and maps the result back to every original draw index, including duplicate programs.

```sh
python3 -B archive.py "$cache"
uv pip install --target "$cache/lcb-verifier-deps" --no-deps sortedcontainers==2.4.0
python3 -B grade.py "$cache" | cmp - observations.json
```

[GPT-4o submissions](https://github.com/LiveCodeBench/submissions/blob/6ca212e9c2039373f6e5069d37ffa9db66e23736/GPT-4O-2024-08-06/Scenario.codegeneration_10_0.2_eval_all.json) · [Claude submissions](https://github.com/LiveCodeBench/submissions/blob/6ca212e9c2039373f6e5069d37ffa9db66e23736/Claude-3.5-Sonnet-20241022/Scenario.codegeneration_10_0.2_eval_all.json)
