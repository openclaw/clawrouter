# Can agreement choose a better frontier patch?

We froze a simple rule before grading the 56 xarray and Matplotlib issues on SWE-bench Verified. For each issue the rule chooses one of three submitted repairs from Claude Opus 4.6, GPT-5.2 high and Gemini 3 Pro high. All three ran mini-SWE-agent 2.0.0.

| Repository | Issues | Opus | GPT | Gemini | Agreement choice | Perfect choice |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| xarray | 22 | 18 | 17 | 18 | 17 | 19 |
| Matplotlib | 34 | 25 | 23 | 24 | 24 | 26 |

The rule switched away from Opus on 17 issues. It lost two Opus successes and rescued none. Gemini supplied the only passing patch on two issues. The agreement rule kept Opus on both. The three archived submissions cost $111.80 across these issues, versus $28.00 for Opus. Replaying them introduced no inference charge. A host that uses only submitted-patch agreement has little reason to pay for these three runs. The [per-issue choices, overlap scores, outcomes and patch digests](three-frontier-patches.csv) include every case.

## Decision rule

For each patch, collect distinct triples of production Python file path, change direction (addition or deletion), and stripped changed line. Include paths under `xarray/` or `lib/matplotlib/` as appropriate. Exclude `tests/` directories, files named `test_*.py`, blank lines and comment-only lines. For each pair of candidates, divide the size of the intersection by the size of the union; score an empty union as zero. Each candidate's score is the sum of its two pairwise overlaps. Choose the nonempty candidate with the largest score, breaking ties in Opus, GPT, Gemini order; default to Opus if all are empty. Choosing the first nonempty candidate in that order also scored 18/22 and 25/34. [PatchFusion](https://arxiv.org/abs/2607.01597) additionally constructs patches from shared edits. We evaluated selection only.

## Why the outcome source matters

The pinned [Gemini submission metadata](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260226_mini-v2.0.0_gemini-3-pro-high/metadata.yaml) reports 69.6% resolved, but its [per-instance summary](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260226_mini-v2.0.0_gemini-3-pro-high/per_instance_details.json) marks all 500 false. That summary would have made agreement look much worse than it was. We used the per-issue evaluation reports for all three models, verifying all 168 outcomes. Opus and GPT's per-instance summaries matched their reports on every case; Gemini's differed on 42 cases. The two sole Gemini successes are [xarray 6599](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260226_mini-v2.0.0_gemini-3-pro-high/logs/pydata__xarray-6599/report.json) and [Matplotlib 20826](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260226_mini-v2.0.0_gemini-3-pro-high/logs/matplotlib__matplotlib-20826/report.json).

For reproduction, use the `assets.logs` prefix in the pinned submission metadata for [Opus](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus/metadata.yaml), [GPT](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high/metadata.yaml) and Gemini. Under each issue ID, `patch.diff` supplies the candidate and `report.json` supplies the Boolean `resolved` (top-level in Gemini's report and nested under the issue ID in the Opus and GPT reports). Freeze choices before reading outcomes. These repositories were previously used in other campaign experiments, so this is an exploratory replay.
