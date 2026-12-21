# Does a different frontier model beat a retry?

[LiveCodeBench](https://github.com/LiveCodeBench/submissions/tree/6ca212e9c2039373f6e5069d37ffa9db66e23736) published ten Python programs per problem at temperature 0.2 for GPT-4o-2024-08-06 and Claude 3.5 Sonnet-20241022. These program-level records allow equal-call comparisons against both same-checkpoint retries. The official full-test verdict is the endpoint. The only signal for routing is a separately executed example from the problem statement.

## Frozen comparison

Use six exploratory tasks (1873_A, 1873_B, 1873_D, 1899_C, 2727, 2728). Separately use 40 LeetCode tasks on basic strings, arrays and collections, selected by title from the pinned submission prefixes before inspecting their verdicts:

```
2755 2756 2777 2779 2785 2786 2800 2816 2817 2819 2825 2828 2832 2833 2834 2839 2847 2854 2855 2856 2866 2868 2869 2870 2872 2877 2881 2884 2886 2887 2888 2892 2902 2917 2920 2954 2977 3150 3194 3206
```

Test each extracted program on the first published example. Execute the Codeforces stdin example as one batch and the LeetCode method with the published arguments. Keep the first answer on a pass. On failure, use the second answer only if it passes that same example. No model sees a judge verdict or writes a new answer in this replay.

For each anchor model, measure the direct, same-model and cross-model policies on the same anchors. Average over all 90 ordered pairs of distinct draw indices within a model and 100 ordered pairs across models per problem. Count a second logical call even if its example fails. Weight problems equally. Report both directions, the strongest fixed model and same-model retry, task-level gains and losses, and how often the public example accepts a program the official judge rejected. Draw pairs share tasks and draws. The task is the unit of comparison. Token use, billed cost and production latency are unavailable.

The two 4 MiB source prefixes are enough for both panels. The archived code and model outputs remain in the operator's cache. The published observations should permit offline routing replay, and the pinned sources should reproduce the example checks.
