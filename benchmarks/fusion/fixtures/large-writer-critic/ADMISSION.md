# When can a draft skip its critic?

The two selective policies first run three public examples. One accepts a fully passing draft immediately. The stricter policy also requires all task-specific behavioral relations to hold. Any failed gate uses the original cross-family critique followed by the original writer's revision. The always-review policy provides the matched control. Selection sees the submitted edit and its public checks only.

The 69 relations use separate inputs. Pretty-bytes compares rounded quantities on either side of a unit boundary. Camelcase compares canonical Unicode forms with several casing options. D3-format checks that trimming preserves the exponent suffix. Ms compares positive and negative durations. The pinned fixes pass all 69. The parents pass 12/24, 18/24, 8/12 and 0/9 respectively.

Across the eight real drafts, seven could not execute and one passed a single public check. All three policies therefore take exactly the same eight review paths, with three logical model calls per block and zero savings. No passing draft reached the stricter gate. The cohort measures neither that gate's false-accept rate nor its ability to identify hidden failures among publicly passing patches. Production routing stays as it was.

From this directory, use the maintenance study's pinned source cache and the checked-in primary report. These comparisons make zero model calls.

```sh
python3 -B gate.py "$cache" --qualify | diff - relation-qualification.json
python3 -B gate.py "$cache" | diff - draft-checks.json
node mentor-admission.mjs | diff - gate-results.json
```
