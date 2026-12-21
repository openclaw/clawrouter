# Does the group-by fallback transfer to independent Pandas problems?

The earlier group-by study found five held-task gains in five source problems. Keep its anchor, alternate, first-case trigger and grader fixed. Include every other multi-case Pandas task in the pinned DS-1000 release whose original problem ID does not occur anywhere in the 40-task group-by panel. Include every eligible perturbation, with no keyword filter on the replication prompts. Freeze this before executing any of the new candidates. The inventory has 159 tasks from 55 independent origin IDs, each with one exposed example and one held case. These are disjoint source problems in the same benchmark and library.

Report both fixed models, both directions, full upstream parity, calls, actual switches, rescues and harms, origin-balanced differences, and achievable coverage of the same archived pair. Keep the rule exactly as deployed in the original replay. A transfer gain requires the 4o-first policy to beat both fixed models on held tasks. Report the result separately from the initial 40 tasks regardless of direction. There are no repeated draws of either checkpoint in this release.

Secondary control registered during replication execution, before observing its scores. For the 4o-first route, use the exact same alternate calls but always deliver Turbo whenever 4o failed the exposed example. This isolates what checking the alternate adds over replacing a failed anchor unconditionally. Apply both rules to the original group-by cohort descriptively. For each panel also report the two-sided exact sign-test probability across original problems with a nonzero change in mean held-task accuracy versus fixed 4o. Treat these as sensitivity measures on benchmark problem groups. They do not supply new draws of either checkpoint.

## Reproduce

Use the interpreter, base packages and existing container image from the [group-by replay](README.md). Install the two additional dependencies required by the reference code or archived submissions into the same cache. The upstream environment names YAML and leaves its version open. Three archived candidate pairs import Dask, which the upstream environment file does not pin. This replay pins each dependency and verifies both imports before running any candidate.

```sh
uv pip install --target "$cache/packages" --python-version 3.10 --python-platform aarch64-manylinux2014 --only-binary ':all:' --link-mode copy 'pyyaml==6.0.2' 'dask[dataframe]==2023.12.1' 'numpy==1.26.4' 'pandas==1.5.3' 'python-dateutil==2.9.0.post0' 'pytz==2024.2' 'six==1.16.0'
python3 -B replay.py "$cache" --panel origin-transfer | diff - origin-transfer.json
python3 -B fallback_control.py | diff - fallback-control.json
python3 -B -m unittest -q test_pandas.py
```

The published grader allows 120 seconds. Each submitted program runs in independent child processes for the full grader and each isolated case, with the same wall-clock limit. A timeout is recorded by case. An abnormal process exit or missing module aborts the grade. The first GPT-4o submission on problem 80 hardcodes nine rows; its loop reaches index eight, where neither branch advances it. This case exercises the wall-clock limit.


A sensitivity analysis excludes all 24 tasks on which the upstream `test_string` predicate is shared between the exposed and held execution. On those tasks the full score includes the original code-form constraint. The remaining 135 have separate input/output cases without that shared predicate. This subset was identified from the pinned graders before examining the replication scores.

## Observed results

| Policy | All held cases passed / 159 | Full upstream solves / 159 | Historical model reads | Actual switches |
| --- | ---: | ---: | ---: | ---: |
| GPT-4o | 65 | 64 | 159 | 0 |
| GPT-4 Turbo | 64 | 64 | 159 | 0 |
| 4o → Turbo on a failed example | **80** | **80** | 246 | 18 |
| Turbo → 4o on a failed example | **80** | **80** | 249 | 21 |

The frozen 4o-first route rescued 16 tasks and lost one relative to 4o. That is a net +15/159 (+9.43 percentage points) for 87 additional model reads. Fifteen original problems improved on their within-origin mean and one regressed. Weighting all 55 origins equally gives +9.64 points. The exact two-sided sign test across the 16 changing origins gives p = 0.00052. Origins all come from one benchmark; the result describes transfer to different Pandas questions within that release.

On the 135 tasks without any shared form test, fixed 4o passed 57, Turbo passed 55 and both routing orders passed 68. The registered 4o-first direction gained 12 and lost one at 209 reads. Ten of its 159 complete-panel selections passed the exposed case and failed the held case. The actual pair contained a held-case solution on 82 tasks. Problem 5 accounted for one missed rescue and problem 131 for the regression.

Checking Turbo after dispatch preserved two held-task solves on the original group-by panel compared with switching unconditionally (27 versus 25, both 59 reads). On the separate 159-task panel both rules scored 80 using the same 246 reads, with zero divergent held-task verdicts. The replicated gain here comes from dispatching on the exposed failure. The incremental value of rechecking the alternate varied by panel.

The frozen replay uses historical versions from one provider and one submission per version. An equal-budget same-checkpoint resample and measured hosting prices remain open controls. A caller needs a labeled acceptance example before choosing its delivered program.
