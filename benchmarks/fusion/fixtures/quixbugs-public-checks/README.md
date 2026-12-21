# Public-check repair transfer on QuixBugs

The [three-repository study](../prospective-writer-critic/VERIFIED-RETRY.md) found one complete repair and a substantial benefit from keeping the parent after an unavailable draft. This independent transfer uses eight short Python algorithms from [QuixBugs](https://github.com/jkoppel/QuixBugs/tree/4257f44b0ff1181dedaedee6a447e133219fcebf). These are intentionally buggy programs from a public educational benchmark. Possible training exposure and their shared provenance limit claims about maintenance work in unfamiliar repositories.

## Registered comparison

Include bucketsort, find_first_in_sorted, is_valid_parenthesization, kth, lcs_length, lis, max_sublist_sum and next_permutation. The original implementation and a natural-language contract are the entire initial task. Exclude trailing module strings containing examples or alternative implementations. No test output or reference implementation is supplied to either independent writer. Task selection used only upstream program and test availability. All eight tasks stay in the results.

The public panel contains the first failing and first passing upstream case on the original, in published file order. When the original passes none, use its first two failing cases. Reserve all other upstream inputs for grading. Per task, generate a further 64 distinct valid inputs from the specified input families, exclude all upstream inputs, and use SHA-256 ordering to choose among the remaining cases. Compare returned values and types through their JSON representations with the pinned corrected program. These 512 generated cases measure transfer within the documented domain. Report complete solves and original retained behavior across all groups. Do not award the original as a solve.

Draw one direct module from each local Q4_K_M model (Llama 3.3 70B and Qwen3-Coder-Next, 80B total and 3B active). Use temperature 0 and seed 37. Acquire independent second draws for both families at temperature 0.35 and seed 113; use the identical prompt and 768-token cap for each. Freeze all 32 requests before grading new model outputs. A capped or missing final answer is unavailable. A single surrounding Python fence is allowed. Only complete modules execute in a read-only, network-isolated Python container. Pin each exact upstream file, local model digest, container image and native response journal. Acquire no weights or paid inference.

Use the shipped runPublicCheckCascade helper with the two stable public check IDs for every policy. Evaluate both guarded and unconditional one-call writers. Compare both directions of mixed retries to both same-family retries and the stronger single writer. Also count any passing proposal among each pair, even when its second draw would be skipped. Keep public decisions and logical path usage separate from the complete acquisition matrix. A general mixed advantage requires one fixed mixed policy to solve at least two tasks beyond its same-first-family retry without losing a solve, and exceed the stronger same-family retry overall.

For a second, conditional collaboration comparison, if the retained first artifact still fails a public check, give its original writer and the other family the identical first submission and observed public examples (arguments, expected values, actual results or unavailable markers). Use the second-draw temperature, seed and budget for both editors. For public-passing first artifacts the workflow ends. Grade raw and guarded revisions and matched blind retries on the same eligible blocks. Report any recovery, regressions and false public acceptances. If there are no eligible blocks, report that outcome.

## Reproduce the source controls

Use Python 3.11+, Node, Docker and the Python image pinned in corpus.py. Source fetching reuses matching local bytes. Run from this directory.

```sh
python3 -B corpus.py "$cache" --fetch | diff - qualification.json
```

Public selection and final grading are separate invocations. The advisor sees two public examples only. Reported complete output agreement is finite-test evidence. Before looking at model grades, freeze an additional implementation check for the three briefs that prescribe a method. Inspect each distinct generated bucketsort for counting occurrences by value, find_first_in_sorted for binary search, and kth for partition-based selection. Publish decisions by source digest. A shortcut that matches every tested value does not count as a method-qualified repair. Claims about complexity remain limited to this code inspection.
