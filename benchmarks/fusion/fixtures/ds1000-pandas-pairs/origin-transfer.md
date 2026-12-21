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
