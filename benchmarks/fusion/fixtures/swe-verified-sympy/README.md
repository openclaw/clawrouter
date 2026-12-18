# Can two failed SymPy repairs produce a passing patch?

On SWE-bench Verified issue `sympy__sympy-13877`, a Claude Opus 4.5 repair preserved the matrix tests but missed the determinant fix. A GPT-5.1 Codex repair fixed the determinant and broke three previously passing tests. Applying the patches in either order produced identical source. We ran all 16 subsets of their four original change hunks. Zero subsets passed the full registered grade.

With the original issue and the public traceback, GPT-6.3 Astra and GPT-6.2 Sol both fixed the defect in one call. The old code called `cancel(ret)` and discarded its return value. Astra assigned the result to `ret`. Sol returned it immediately from the same branch. Both reuse an existing SymPy operation. [Original issue](https://github.com/sympy/sympy/issues/13835) · [Exact parent](https://github.com/sympy/sympy/tree/1659712001810f5fc563a443949f8e3bb38af4bd)

| Source | Public examples / 7 | Previously passing matrix functions / 152 | Registered fix / 1 | Preservation / 110 |
| --- | ---: | ---: | ---: | ---: |
| Parent | 4 | 152 | 0 | 110 |
| Published reference | 7 | 152 | 1 | 110 |
| Claude Opus 4.5 | 7 | 152 | 0 | 110 |
| GPT-5.1 Codex | 7 | 149 | 1 | 107 |
| Full donor union | 7 | 149 | 1 | 107 |
| Direct Astra or direct Sol | 7 | 152 | 1 | 110 |
| Astra revision, any draft condition | 7 | 152 | 1 | 110 |

Public examples compared expanded determinants for seven matrix sizes. The registered fix also checked that the returned value itself equaled zero. All 111 registered outcomes for each original donor matched its published evaluation. The local replay used Python 3.9.6 and mpmath 1.3.0. The original test module also had four expected failures and one skip. The registered tests overlap this module. [Claude report](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_claude-opus-4-5-20251101/logs/sympy__sympy-13877/report.json) · [Codex report](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_gpt-5.1-codex/logs/sympy__sympy-13877/report.json)

## Cost of involving the donors

Four independent Astra revisions received 16,046 original source bytes, the public issue, pass/fail observations for each donor on the seven examples, and counts of regressions on the original matrix module. We gave each revision neither draft, Claude only, Codex only, or both, in that order. All four returned byte-identical edits. Their marginal catalog tariffs were $0.143364, $0.152804, $0.151384 and $0.160244. Each arm used observations from both archived trajectories, whose published costs sum to $1.6628615. The cases were selected retrospectively by examining failed benchmark reports. Models received no benchmark test or grading result.

Two separate direct controls received the full public issue, including the matrix formula, example outputs and traceback, and 16,033 bytes of original code mechanically located around those traceback lines. Direct Astra cost $0.142604 and direct Sol cost $0.036531. Both passed. The six new requests totaled $0.786931 at catalog tariffs and $0.006 in fixed gateway charges. These comparisons establish that a fresh model can recover this issue; they measure one draw per condition on a single selected issue.

## Reproduce a candidate

From this directory, emit a standard SWE-bench JSONL prediction for `opus`, `codex`, `astra` or `sol`. Each named output uses the exact stored patch bytes. Use the normal SWE-bench evaluator with the Verified dataset and this single instance. [Evaluation harness](https://github.com/SWE-bench/SWE-bench#usage)

```sh
python3 prediction.py sol > prediction.jsonl
```

For `mask-0` through `mask-15`, supply the original SymPy tree at commit `1659712001810f5fc563a443949f8e3bb38af4bd`. Bits 0 and 1 select the two Claude hunks. Bits 2 and 3 select the Codex hunks. The generator checks the affected source bytes, applies the chosen hunks in a temporary directory and emits a single patch against the original. The smallest subset passing all seven public probes and all 152 previously passing matrix functions was `mask-3`, the Claude pair. The full union is `mask-15`.

```sh
python3 prediction.py mask-15 --source "$SYMPY_PARENT" > union.jsonl
```

To reproduce the public subset selection, use a POSIX Python 3.9 environment with mpmath 1.3.0 and the original compressed source archive. The selector checks its digest, extracts disposable copies and runs each subset in fresh interpreters. It uses the seven public examples and retains every matrix test function that passed on the original parent. Among qualifying subsets it minimizes changed lines, then hunk count, then numeric mask. The benchmark grading patch is absent from this step. [Pinned SymPy source archive](https://codeload.github.com/sympy/sympy/tar.gz/1659712001810f5fc563a443949f8e3bb38af4bd)

```sh
python3 select_subset.py "$SYMPY_ARCHIVE"
```

The archived donor diff sources and SymPy’s license accompany the replay. [Claude diff](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_claude-opus-4-5-20251101/logs/sympy__sympy-13877/patch.diff) · [Codex diff](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_gpt-5.1-codex/logs/sympy__sympy-13877/patch.diff) · [SymPy license](sympy-LICENSE.txt)
