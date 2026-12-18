# What survives when both frontier patches fail?

On the 500 SWE-bench Verified issues, 112 defeated both mini-SWE-agent 1.16.0 submissions, Claude Opus 4.5 and GPT-5.1 Codex. For each of those 112 issues we matched the two evaluators' individual pass and fail lists to the benchmark's literal test IDs. All 224 reports contained an applied patch, an unresolved grade and complete outcomes for both required groups.

| Observation among 112 jointly failed issues | Issues |
| --- | ---: |
| The models passed different sets of repair targets | 6 |
| Each passed a repair target missed by the other | 0 |
| At least one donor passed each repair target | 8 |
| Both donors passed every preservation test | 87 |
| At least one donor passed each repair **and** preservation test | 2 |

Of these 112 issues, 51 have only one registered repair target. The other 61 allow different targets to be split between the two models. Neither cohort supplies an example of that split. Two issues present a different opportunity: one patch repairs the defect but regresses behavior the other preserved.

| Issue | Passed the repair target | Preservation passed by Opus | Preservation passed by Codex |
| --- | --- | ---: | ---: |
| Matplotlib 20826, shared-axis labels after clearing | Opus | 671/673 | 673/673 |
| SymPy 13877, symbolic determinant | Codex | 110/110 | 107/110 |

The published Codex diff for Matplotlib is empty (SHA-256 of zero bytes). Its preserved tests come from the original code; mechanically adding its edits leaves the Opus patch unchanged. Both SymPy diffs contain edits. [Matplotlib Codex patch](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_gpt-5.1-codex/logs/matplotlib__matplotlib-20826/patch.diff)

A perfect whole-patch selector could solve 388/500. Covering each required test with at least one donor on two more issues identifies places to try synthesis. It gives no executed solve for either one. New code can also solve issues on which both donors fail the same test. Registered tests can contain multiple assertions. [Original paired results](README.md) · [Per-issue projection and report digests](subtest-overlap.csv)

## Reproduce

Run `python3 subtest_overlap.py` from this directory to summarize the checked-in CSV with the Python standard library. To regenerate it, use Python 3.11+ with PyArrow and a directory containing these inputs:

- Save the two pinned `per_instance_details.json` files as `opus.json` and `gpt.json`. The existing replay checks the SHA-256 of both submissions. [Opus summary](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_claude-opus-4-5-20251101/per_instance_details.json) · [Codex summary](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_gpt-5.1-codex/per_instance_details.json)
- Save the pinned Verified test table as `official.parquet`. The collector checks its file digest and all 500 issue IDs. [Verified test table](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/blob/c104f840cc67f8b6eec6f759ebc8b2693d585d4a/data/test-00000-of-00001.parquet)
- For each issue marked unresolved by both summaries, save the two original S3 reports as `reports/opus--ISSUE.json` and `reports/gpt--ISSUE.json`. Substitute the issue ID in these two example URLs. [Opus report](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_claude-opus-4-5-20251101/logs/matplotlib__matplotlib-20826/report.json) · [Codex report](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20251124_mini-v1.16.0_gpt-5.1-codex/logs/matplotlib__matplotlib-20826/report.json)

```sh
python3 subtest_overlap.py --collect "$INPUTS" > rebuilt.csv
cmp rebuilt.csv subtest-overlap.csv
```

A missing report, unapplied patch or incomplete test group keeps the issue in the denominator with an unknown result. Each qualified CSV row divides both test groups into four disjoint counts: both passed, only Opus passed, only Codex passed and both failed. The collection used the published grades as retrospective diagnostics.
