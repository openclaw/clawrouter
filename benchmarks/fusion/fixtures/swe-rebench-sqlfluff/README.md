# Which issue did both Fusion workers see?

This replay compares four archived SWE-like coding attempts on each of 110 Spring issues. O0, O1 and O2 are Claude Opus 5 draws 0, 1 and 2. S1 is GPT-5.6 Sol draw 1. All four received the same issue section on every task. On 94 tasks it matched the published statement. On 16, the archived issue ended before the published “Additional acceptance criteria” section. Both versions still describe the underlying problem.

| Issue section in first request | Issues | O0 solved | S1 solved | O1 solved |
| --- | ---: | ---: | ---: | ---: |
| Matches published task | 94 | 66 | 52 | 67 |
| Published task adds criteria | 16 | 3 | 2 | 3 |

These groups contain different tasks. Their score difference cannot measure the causal effect of the extra text. The comparison covers the first user issue section and makes no claim about later tool interactions. It normalizes CRLF and outer whitespace and preserves internal whitespace. A prefix must end on a line boundary. An ambiguous scaffold wrapper is reported as unavailable.

To rebuild `prompt-parity.csv`, pass the published task table and the local Spring trajectory shards to the projection. It reads no evaluator grades. The existing Spring panel fixes the issue set. The projection checks the identity and canonical draw of each trajectory, rejects missing or duplicate attempts, and emits one row per distinct comparison within each issue. With a decoded trajectory and a UTF-8 statement, the single-example comparison needs only Python's standard library.

```sh
python3 project_prompts.py "$TASKS_PARQUET" "$SPRING_TRAJECTORIES"/*.parquet > observed-parity.csv
diff -u prompt-parity.csv observed-parity.csv
python3 compare_prompt.py trajectory.json problem.txt
```

## Shared tests on SQLFluff

We selected every SQLFluff issue in the panel before inspecting its individual grades. We wrote 19 probes from the published statements, froze them before examining the patches, and applied the same observer to the original parent, reference and four submitted repairs. Each observation repeated in two fresh interpreters. Each parent failed a target the reference passed. After scoring, review tightened the 7615 column check to match the qualified operand beside the placeholder. Every recorded pass/fail outcome was reproduced with the tighter check. The 7615 no-cast probe also failed on the parent, so it was excluded from the preservation requirements.

| Issue | What the shared observer checked | Public checks passed by O0 / O1 / O2 / S1 | Official results in that order |
| --- | --- | --- | --- |
| 7615 | PostgreSQL placeholder qualification and casts | 5 / 5 / 5 / 5 of 5 | fail / pass / fail / fail |
| 7617 | Independent lint diagnostics when Python templating is ignored | 5 / 5 / 5 / 5 of 5 | fail / pass / fail / pass |
| 7622 | SQLite quote style, conversion, config errors and lint-only behavior | 5 / 5 / 5 / 5 of 9 | fail / fail / fail / fail |

On the first two tasks the public examples accepted five repairs which failed the independent benchmark. On the third, all four repairs missed the same four probes. Their archived issue mentions optional backticks. It omits the published option name `prefer_quoted_keyword_style`, its enumerated values and the invalid-value requirement. A shared test can reveal missing behavior, but cannot establish that the workers received that requirement.

These are retrospective choices: a reference repair is needed to qualify a target and to establish which existing behavior both controls preserve. The selector keeps O0 unless it fails a required probe and the challenger passes every required probe. It retained O0 on all three issues. A successful candidate was available on one issue with S1 and two with O1. `replay.py` fixes choices before reading the official grades.

```sh
python3 replay.py
python3 -B -m unittest discover -p 'test_*.py'
```

For a fresh behavioral measurement, use a disposable Python 3.13 environment with the pinned packages. Place the matching original source in an isolated checkout and apply the desired trajectory's `model_patch` or the published reference `patch`. `attempts.csv` supplies each base Git SHA, trajectory ID, patch digest and binary grade. The observer imports SQLFluff from the supplied source and uses the installed 4.0.4 package metadata to discover its plugins. Run each candidate with filesystem and network isolation appropriate for third-party code. Each named probe emits its observed SQL, diagnostic codes or exception, and pass flag as JSON.

```sh
python -m pip install -r requirements.txt
python -I -B observe.py "$SQLFLUFF_CHECKOUT" 7622
```

The scalar observations and issue-derived probes adapt Nebius SWE-rebench under CC BY 4.0. The recorded package versions reproduce the local execution environment. [Pinned Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Pinned task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Dataset license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)
