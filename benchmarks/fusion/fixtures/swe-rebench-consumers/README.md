# Do frontier repairs work in the consuming tool?

This benchmark follows a formatted import into mypy and a rendered WTForms button into Chromium and back into its originating Python form. It uses two Spring SWE-rebench issues whose archived and published prompts match. The cases were chosen for their local, executable consumers. Each has five canonical Claude Opus 5 and five GPT-5.6 Sol attempts.

| Issue | Parent meeting downstream targets | Reference | Archived repairs meeting all targets | Archived repairs passing the registered suite |
| --- | ---: | ---: | ---: | ---: |
| isort 2491, default formatter | 0/3 | 0/3 | 2/10 | 0/10 |
| WTForms 892, submit button | 0/3 | 3/3 | 10/10 | 0/10 |

The isort issue reports a type-ignore directive moving to another line. Mypy confirmed that moving the directive in the calibration input both exposed the missing attribute and produced an unused-ignore error. We checked a renamed binding, an adjacent unsuppressed error, existing bindings and idempotence. After observing the default-profile results, we inspected the registered test and repeated the same probe with isort's Black profile. The parent still passed zero targets, but the reference and all ten submitted patches passed all three. The registered test also exercises other layouts. Formatter configuration materially changes what this probe can distinguish.

For WTForms, Chromium decoded each action button's HTML, constructed its native form entry list using the activated submitter and returned those entries to the candidate's Python form. All ten candidates round-tripped the three specified action values and preserved existing boolean submit-field behavior. Eight passed nine of ten registered tests and two passed six. The public probe covers plain button labels, selected values, and a form action. The full registered contract also exercises label overrides and markup.

The primary is Opus draw *k* and the challenger is Sol or Opus draw *(k+1) mod 5*. A challenger must pass every preservation check and improve the target count to replace the primary. In the ten mixed-provider comparisons, downstream checks and a simpler headline check made the same two switches. Both selected patches failed the independent suite. None of these three selectors (including always-primary) could select a fully correct archived patch on these issues. Five draws repeat the same issue. No production policy change follows from this panel.

## Replay

From this directory run `python3 -B replay.py` and `python3 -B -m unittest test_consumers`. These commands use only the recorded observations and Python's standard library. The script selects the candidates before joining their independent grades. The snapshot identifies each pinned trajectory and patch hash. The local registered-test file reports how many tests actually ran. WTForms' clean parent could not collect the tests because the new public field was absent.

To run fresh observations, supply a disposable source tree at the pinned parent with the candidate patch applied and a Python environment containing the packages in `requirements.txt`. The candidate runner imports the package from the supplied tree. The installed isort distribution supplies version metadata. The experiment used CPython 3.13.18 and Chromium headless shell 156.0.8078.4. The browser probe parses inert fragments, accepts plain native controls with supported attributes, and reads form data without navigating. Each original candidate ran twice under an isolated worker process. Review tightened the directive, binding and native submission predicates. Re-executing all twenty candidates preserved every recorded outcome.

```sh
python3 -B probe.py isort --source "$ISORT_SOURCE" --python "$PROBE_PYTHON"
python3 -B probe.py isort --source "$ISORT_SOURCE" --python "$PROBE_PYTHON" --isort-profile black
python3 -B probe.py wtforms --source "$WTFORMS_SOURCE" --python "$PROBE_PYTHON" --chromium "$CHROMIUM"
```

Pinned parents are [PyCQA/isort](https://github.com/PyCQA/isort/tree/ae91dadf34951e316d5a81ffe7ac086952f1da65) and [pallets-eco/wtforms](https://github.com/pallets-eco/wtforms/tree/22fb0dc9cc57327e5a7ce620f59d7f6da1788343). The issue-derived probes and scalar observations adapt Nebius SWE-rebench under CC BY 4.0. [Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Dataset license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)

[Replay reactive subscribers joining an in-flight computation](../swe-rebench-reactive/README.md)
