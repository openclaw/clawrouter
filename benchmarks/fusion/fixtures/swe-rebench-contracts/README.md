# Compare the issue a worker saw with the published grading contract

For 15 of 110 SWE-rebench Spring Python issues, the archived Claude Opus 5 primary saw the published problem statement with its entire acceptance-criteria suffix missing. Another issue differed for a reason this check does not classify. Ninety-four matched. Among the eight issues where we ran an independent GPT-6.3 Astra patch selector, Loguru and PyGMT lacked the published suffix. The judge had received the original worker's version.

Run `python3 issue_contract.py TRAJECTORY.json TASK.json` before comparing a new worker or judge with an archive. The command compares the archived user issue and the corresponding task row at the same instance ID. It trims outer whitespace, preserves the body, and reports whether a declared, nonempty trailing interface accounts for the entire difference. The output contains hashes. A different issue, ambiguous prompt boundary, or invalid published statement fails validation. An unclassified difference warrants inspecting the two source versions.

## A direct frontier coding control

We took the first issue from a previously sealed, hash-ordered eight-repository panel, Delgan/loguru #1451. An independently written missing-format-key probe rejected the parent and accepted all three archived repairs. All three failed the official benchmark. We then found additional requirements in the published statement about binding extra values, behavior with both catch settings, available keys and configured record patchers. The following direct-generation diagnostic was designed after observing those failures. [Issue and upstream change](https://github.com/Delgan/loguru/pull/1451)

| Input and author | Fix tests passed (of 2) | Preservation tests passed (of 22) |
| --- | ---: | ---: |
| Unmodified parent | 0 | 22 |
| Archived Opus 5, draw 0 | 1 | 22 |
| Archived GPT-5.6 Sol, draw 1 | 0 | 22 |
| Archived Opus 5, draw 1 | 0 | 22 |
| GPT-6.3 Astra, archived worker issue | 0 | 22 |
| GPT-6.3 Astra, published issue with additional criteria | 2 | 22 |

Two independent GPT-6.3 Astra requests used identical parent-source excerpts, medium reasoning effort, 4,096 completion tokens, the same structured edit format, and no tools. The archived issue was sent first. The published criteria were the only intentional request difference. Neither request contained candidate patches, benchmark tests, grades or the upstream solution. The two tariffs were $0.117084 and $0.099124 respectively. This single, unreplicated comparison is about the information available to the generator. It cannot establish a causal effect size, a gain from fusion, or a general direct-Astra coding score.

The matched subset also matters when interpreting generator diversity. On the 94 identical Spring inputs, Opus draw 0 solved 66, Sol draw 1 solved 52, and a second Opus solved 67. Sol could rescue one failed primary and the second Opus could rescue five. On the 15 missing-criteria inputs, the same counts were 3, 2 and 3, with zero available rescues in either arm. Task difficulty and repository mix may differ between the subsets.

## Reproduce

- Run `python3 -B -m unittest discover` in this directory.
- To rebuild the CSV with Python 3.11+ and PyArrow, run `python3 collect_contracts.py TASK_PARQUET SPRING_SHARD_DIRECTORY SPRING_SHA256_TXT > rebuilt.csv`, then `cmp rebuilt.csv spring-contracts.csv`. The collector verifies the 4,864,925-byte task table, the Spring digest manifest, and each complete input shard. The original comparison read cached ranges for the selected configuration from the pinned Spring publication. It did not download or hash all 37 whole Spring shards. [Task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39/data) · [Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Digest manifest](https://github.com/openclaw/clawrouter/blob/3ce0d31e9a2301659792c22a08b51002ca41ba88/benchmarks/fusion/fixtures/swe-rebench-retries/spring-sha256.txt)
- To verify the two generated repairs, use a separate copy of parent commit `2abeb0fa6d7be4b0455c6e0b580b1e9dab19005e` for each. Apply the corresponding checked-in patch with `git apply`. From the pinned task table, extract `test_patch` for instance `delgan__loguru-1451` and apply it. From the repository root, run `python -m pytest -q tests/test_add_option_format.py`. This module contains the two official FAIL_TO_PASS and 22 PASS_TO_PASS cases. The local replay used Python 3.13.18, pytest 8.4.1 and freezegun 1.5.0. Four truncated parameterized names in the published list each matched exactly one collected case by prefix. Both patch files were applied and graded independently on macOS. [Pinned Loguru parent](https://github.com/Delgan/loguru/tree/2abeb0fa6d7be4b0455c6e0b580b1e9dab19005e)

The scalar audit adapts Nebius SWE-rebench data under CC BY 4.0. The generated patches contain context from Loguru under its MIT license. [Trajectory license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE) · [Loguru license](loguru-LICENSE.txt)

## Did the grader exercise the reported behavior?

After sealing candidates, choose a pytest node that exercises the user-facing behavior. In the evaluator environment, apply the published tests and run the observer from the graded repository root. Use separate output files for the parent, reference and each candidate.

```sh
python "$FIXTURES/grade_coverage.py" task.json "$WITNESS" --out registered.json
python "$FIXTURES/grade_coverage.py" task.json "$WITNESS" --include-witness-file --out expanded.json
```

The first command selects the files containing the published fix and preservation nodes. The second also selects the witness file. Both report which declared node IDs match, enclosing collection errors or skips, and actual pytest phases for each matching case. An empty case map means no matching case was observed. A setup skip has no successful call phase. For parameterized tests the report gives registration per collected case. It uses literal node IDs and whole-function selectors. Grader-specific aliases need separate verification. The pytest exit status covers every test in the selected files. The instance ID and base commit come from the task row. Confirm the checkout and applied patches separately. Keep this output on the grader side.

On omni-us/jsonargparse 770 the user asked to bind `dim` to `torch.argmax` in YAML. The sole registered fix test checked rejection of an invalid parsing option. The accompanying test patch also included `test_get_params_torch_function_argmax`. None of the ten registered nodes selected its file. When we added the file, pytest collected the PyTorch case and skipped it during setup on both the parent and reference. The official image contained neither PyTorch nor typeshed-client. Seven sealed repairs passed a separate standard-library callable probe, failed the registered fix test and passed all nine preservation tests. The reference passed all ten registered tests and failed that probe. These observations leave the original YAML example ungraded in the official image. [Upstream change](https://github.com/omni-us/jsonargparse/pull/770) · [SWE-rebench dataset](https://huggingface.co/datasets/nebius/SWE-rebench)
