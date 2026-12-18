# Selecting frontier repairs with a public reproduction and a preservation check

All 40 candidate patches fixed the behavior covered by their public reproduction. The independent benchmark accepted 27. None of the four reproductions distinguished the two patches in any of the 40 paired comparisons, even though some candidates had different grades. Execution exposed a gap in test coverage on these issues.

The targeted NiceGUI issue came from an earlier panel where a textual judge missed a passing Opus retry. We also took every SQLGlot issue from the previously fixed Spring pool of ordinary Python tasks. SQLGlot #7457 had appeared in the panel. The two other SQLGlot issues had no previously opened per-issue results in this study. The author knew the earlier panel outcomes. The probes were frozen against the public issue and unchanged parent before inspecting the candidate diffs or opening the two additional issues' grades. Neither the source benchmark's test patches nor its expected test names were used to choose a candidate.

| Public reproduction | Preservation check | Archive passes, Opus / Sol (five draws each) |
| --- | --- | ---: |
| NiceGUI #5914, refresh a subpage from a button nested in a card and finish the async render | Refresh from a non-nested button | 3 / 0 |
| SQLGlot #7187, parse and regenerate a DuckDB ordered window with IGNORE NULLS | Existing window parse and generation | 5 / 4 |
| SQLGlot #7457, round-trip BigQuery AI.FORECAST with table and named arguments | Ordinary BigQuery function round-trip | 5 / 0 |
| SQLGlot #7479, typed BigQuery AI scalar calls with the documented spelling and round-trip | Ordinary BigQuery function round-trip | 5 / 5 |

NiceGUI used its in-process ASGI client to click the real buttons and await a second render. This checks callback behavior without a browser. The other probes imported and exercised the actual SQLGlot parser, expression classes and generator. Each parent passed its preservation check and failed its regression check twice. Both checks ran twice on each candidate in separate, network-isolated Python processes. That gave 176 process-level checks on four parents and 40 candidates. All results were valid and stable. The NiceGUI runtime used its tracked dependency lock and Python 3.13.18. Only changes to the upstream runtime package were applied for execution.

For each issue we paired Opus 5 draw zero with GPT-5.6 Sol draw one, or with Opus draw one. Either policy retained the primary and solved 3/4. The second Opus had a passing patch available on all four. Across five cyclic pairings both selection arms scored 18/20, the same as keeping Opus. The mixed ceiling was 18, and the second-Opus ceiling was 20. Five rotations reuse the same four issues. The additional verification consumed no inference calls. Generation costs were unavailable.

## Run

From this directory run `node select.mjs > choices.json` and then `python3 replay.py --choices choices.json`. Selection consumes the frozen probe hash and observations alone. Replay joins the exact patch hashes to the matched grades after selection. Run `node --test select.test.mjs` for the decision rules. The experiment and the existing Fusion probe workflow share the same two-candidate selection function. This experiment falls back to its primary on ambiguous evidence. The benchmark agent retains its original strong-writer fallback.

For a new observation, apply the archived production patch to a clean copy of its pinned parent. In an isolated interpreter with the matching runtime dependencies run `python -I -B probe.py ISSUE_ID SOURCE_DIRECTORY preservation` and repeat with `regression`. Repeat both checks in new processes. Each invocation verifies which package it imported. A command error, invalid receipt or inconsistent repetitions must be treated as invalid evidence. The source configurations were `swelike-py/claude-opus-5-high-tools-2026` and `swelike-py/gpt-56-sol-medium-tools-2026`. The receipt contains the SHA-256 of each exact archived UTF-8 patch. The grade projection required the archived evaluation to match the selected canonical run.

| Issue | Parent |
| --- | --- |
| NiceGUI #5914 | [b6c2d3d](https://github.com/zauberzeug/nicegui/tree/b6c2d3dd191acb488427e8eae6ab2c868b547636) |
| SQLGlot #7187 | [0e8d082](https://github.com/tobymao/sqlglot/tree/0e8d0824c40ac46c5e7275180cf2eaae6810f805) |
| SQLGlot #7457 | [e8bbc80](https://github.com/tobymao/sqlglot/tree/e8bbc8044ac10a550eaf7da762987270fee8d81d) |
| SQLGlot #7479 | [3835725](https://github.com/tobymao/sqlglot/tree/38357253ee1f2847bd14e0a7b68baf5a2c0a2228) |

The scalar data and issue-derived reproductions adapt Nebius SWE-rebench under CC BY 4.0. [Pinned Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Public task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39/data) · [Trajectory license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)
