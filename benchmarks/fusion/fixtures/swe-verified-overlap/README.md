# Where a second frontier model could help

How much could choosing between two completed coding attempts improve issue resolution? The published Opus 4.5 and GPT-5.1 Codex submissions used mini-SWE-agent 1.16.0 on the same 500 SWE-bench Verified issues. The two submissions share a release date and harness version. The models and operating settings are those of their submitters.

| Outcome | Issues |
| --- | ---: |
| Both solved | 314 |
| Only Opus solved | 58 |
| Only GPT solved | 16 |
| Neither solved | 112 |

Opus solved 372/500 (74.4%) and GPT solved 330/500 (66.0%). Choosing a correct patch whenever one exists would reach 388/500 (77.6%). Choosing perfectly would need access to the resolution label. The two trajectories together cost an estimated $655.06 across the 500 issues, compared with $360.62 for Opus and $294.44 for GPT alone.

## Can call counts identify a good switch?

We selected the two submissions and specified the split and threshold search before aggregating the outcomes. The first byte of the SHA-256 hash of each UTF-8 issue ID assigns even values to calibration (261) and odd values to evaluation (239). Calibration fixes both the primary model and the escalation threshold. At evaluation time the policy can see how many calls the primary used. If it escalates, it pays for both complete trajectories and always selects the independent challenger.

| Held-out policy | Resolved / 239 | Switches | Rescues | Regressions | Historical USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Opus solo | 176 | 0 | 0 | 0 | 176.85 |
| Opus first, calibrated threshold | 176 | 0 | 0 | 0 | 176.85 |
| GPT solo | 160 | 0 | 0 | 0 | 144.11 |
| GPT first, calibrated threshold | 160 | 2 | 0 | 0 | 150.15 |

Candidate thresholds were never, always, or at least 10, 20, 40, 80 or 160 calls. Strong-first starts with the better calibration solo and allows up to 125% of its calibration cost. Cheap-first starts with the cheaper calibration solo and allows up to the better solo's calibration cost. Within the cap, choose the most calibration solves, then the lowest cost and fewest switches. Strong-first selected never. Cheap-first selected 80 calls and spent $6.04 more on held-out issues for the same resolution count as GPT alone.

This is a replay of two independent historical runs. It cannot measure a writer revising a patch after feedback, an early timeout, cache reuse, or the cost and reliability of judging the patches. The summaries provide terminal outcomes and omit failure causes.

## Reproduce

Download the two linked `per_instance_details.json` files as `opus.json` and `gpt.json`, then run the command below. The replay verifies both SHA-256 digests, reads the per-issue labels and costs, and prints the full comparison. It uses only the Python standard library. [Opus submission data](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_claude-opus-4-5-20251101/per_instance_details.json) · [GPT submission data](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_gpt-5.1-codex/per_instance_details.json)

```sh
python3 replay.py opus.json gpt.json
```

## Transfer to two newer models

We froze both November policies before reading the February outcomes. Apply them unchanged to the submissions for Opus 4.6 and GPT-5.2 (high) using mini-SWE-agent 2.0.0. The 239 evaluation issues are the same. This measures transfer across model and harness versions.

| Held-out policy | Resolved / 239 | Cost USD |
| --- | ---: | ---: |
| GPT-5.2 solo | 169 | 114.69 |
| GPT first, switch to Opus at 80 calls | 171 | 120.55 |
| Opus 4.6 solo or strong-first | 181 | 135.64 |

Of the three switches, two rescued issues and zero regressed. The two extra resolutions cost $5.86 in total above GPT alone. Opus alone solved ten more than the switching policy for another $15.08. Across all 500, 335 were solved by both, 43 by Opus alone, 29 by GPT alone and 93 by neither. The per-issue hindsight ceiling was 407/500. The three observed switches are too few to establish a stable gain.

To reproduce this table, append `--transfer opus-feb.json gpt-feb.json` to the command above after saving the two newer submissions. [Opus 4.6 submission data](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus/per_instance_details.json) · [GPT-5.2 submission data](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high/per_instance_details.json)
