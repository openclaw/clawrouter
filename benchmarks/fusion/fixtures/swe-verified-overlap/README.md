# Where a second frontier model could help

How much could choosing between two completed coding attempts improve issue resolution? The published Opus 4.5 and GPT-5.1 Codex submissions used mini-SWE-agent 1.16.0 on the same 500 SWE-bench Verified issues. The two submissions share a release date and harness version. The models and operating settings are those of their submitters.

| Outcome | Issues |
| --- | ---: |
| Both solved | 314 |
| Only Opus solved | 58 |
| Only GPT solved | 16 |
| Neither solved | 112 |

Opus solved 372/500 (74.4%) and GPT solved 330/500 (66.0%). Choosing a correct patch whenever one exists would reach 388/500 (77.6%). Choosing perfectly would need access to the resolution label. The two trajectories together cost an estimated $655.06 across the 500 issues, compared with $360.62 for Opus and $294.44 for GPT alone.

[Empty primary patch fallback](empty-patch.md) measures a single GPT retry only when Opus submits zero bytes.

[Exact patch agreement](agreement.md) evaluates stopping after two identical older submissions instead of always running a third model.

The two individually unresolved patches covered every registered test between them on two of 112 jointly failed issues. [Per-test comparison](subtest-overlap.md)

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

## Apply a fallback to SWE-bench predictions

When a completed coding attempt submits an empty string or null for `model_patch`, the file tool plans one independent attempt for that issue. Run it from the repository root. The first command prints a JSON array of issue IDs in primary order. Run your fallback model on those IDs and save its predictions to `retry.jsonl`. The second command writes one complete SWE-bench JSONL submission under the supplied run name.

```sh
node scripts/fusion-swe-patch-fallback.mjs plan primary.jsonl > retry-ids.json
node scripts/fusion-swe-patch-fallback.mjs apply primary.jsonl retry.jsonl fused-run > fused.jsonl
```

Each prediction needs a unique `instance_id` and an explicit `model_patch`. SWE-bench recognizes both an empty string and JSON null as empty patches. A whitespace-only string stays with the primary. A missing field fails validation. Apply preserves primary issue order and copies each selected record, including extra fields. It sets `model_name_or_path` on every row so the evaluator sees one named run. An existing full fallback submission also works. Its extra predictions are ignored after validation. A missing required fallback or duplicate ID fails before any submission rows are printed. Use an empty retry file when the plan is empty. Both commands run locally and make no model requests. [SWE-bench empty prediction handling](https://github.com/SWE-bench/SWE-bench/blob/02e7a74ffd0b707aab73d203fe87bdc7c76afc8e/swebench/harness/run_evaluation.py#L627-L636)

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

## Is the headroom specific to crossing model families?

Across the same 500 public issues, two generations of Claude had the same hindsight ceiling as the newer Claude/GPT pair. Both had 29 more solved issues available than their best single member. The sets of solved issues can differ even when the totals match.

| Pool | Best member | Solved by at least one | Additional possible | Historical cost of all included trajectories |
| --- | ---: | ---: | ---: | ---: |
| Opus 4.5 + GPT-5.1 Codex | 372 | 388 | 16 | $655.06 |
| Opus 4.5 + Opus 4.6 | 378 | 407 | 29 | $636.38 |
| Opus 4.5 + GPT-5.2 | 372 | 400 | 28 | $597.41 |
| GPT-5.1 Codex + Opus 4.6 | 378 | 396 | 18 | $570.20 |
| GPT-5.1 Codex + GPT-5.2 | 364 | 384 | 20 | $531.22 |
| Opus 4.6 + GPT-5.2 | 378 | 407 | 29 | $512.54 |
| All four | 378 | 417 | 39 | $1,167.61 |

Choosing the right attempt for every issue would require its outcome in advance. Pooling the trajectories gives a ceiling for selection. A model that writes a new patch can behave differently. Both the model version and the harness changed between the November and February cohorts. This comparison cannot isolate the effect of switching providers or distinguish it from ordinary sampling variation.

### A repository-only routing rule

Before examining the per-repository counts, we fixed Opus as the incumbent and allowed GPT for a repository only if its November calibration sample included at least eight issues and four disagreements, GPT solved strictly more of them, and GPT cost less in total. A tie, unseen repository or insufficient evidence retains Opus. The rule runs one model per held-out issue and charges only for that trajectory. Aggregate results of the public cohorts had already been examined.

No repository qualified on the 261 calibration issues. The policy consequently selected Opus on all 239 held-out issues in each cohort. It solved 176 for $176.85 in November and 181 for $135.64 in February, exactly matching the corresponding Opus solos. We did not change the thresholds after seeing the result.

The existing four-file transfer replay reproduces all six pair ceilings, the four-member ceiling, and the fitted repository policy.

## Does relative effort identify the better patch?

The four-file replay also compares both models' completed API call counts before choosing a patch. Start with Opus. Call GPT when the Opus count ranks at or above the 80th percentile of its calibration counts. Accept GPT when its own percentile is at least 25 percentage points below Opus's. Each percentile includes tied counts. Calibration uses the 261 November issues and a separate distribution per model. Neither decision sees the resolution label. The two controls either accept every challenger on the same escalations or call both models on every issue and apply the same acceptance rule.

| Evaluation on 239 issues | Solved | GPT attempts paid for | GPT patches selected | Rescues / regressions against Opus | Historical USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| November Opus solo | 176 | 0 | 0 | 0 / 0 | 176.85 |
| November gated | 177 | 45 | 6 | 1 / 0 | 236.46 |
| November accept every challenger | 168 | 45 | 45 | 4 / 12 | 236.46 |
| November always run both | 177 | 239 | 29 | 3 / 2 | 320.96 |
| February Opus solo | 181 | 0 | 0 | 0 / 0 | 135.64 |
| February gated, frozen ranks | 180 | 34 | 1 | 0 / 1 | 167.86 |
| February accept every challenger | 175 | 34 | 34 | 3 / 9 | 167.86 |
| February always run both | 180 | 239 | 1 | 0 / 1 | 250.33 |

Escalations pay for both complete trajectories, including rejected challengers. The historical costs in the table cover evaluation only. Acquiring both November calibration submissions from scratch at their reported costs would add $334.10. Aggregate outcomes of these cohorts were already public when we fixed this rule. The target was to improve on Opus in both cohorts within 125% of its cost. November exceeded that budget and February lost a solve.

### Recalibration after the harness changed

The median calibration call counts changed from 32 to 23 for Opus and from 18 to 30 for GPT. After observing the frozen result, we recomputed the two percentile distributions from the 261 February calibration issues using only call counts. Thresholds and evaluation IDs stayed fixed. The recalibrated rule paid for GPT on 56 issues, selected it on 15, rescued one and regressed five. It solved 177 for $182.99. Accepting all 56 challengers solved 178 for the same cost. Running both on every issue solved 173 for $250.33. The 522 February calibration trajectories had a combined historical cost of $262.21. This diagnostic used existing submissions and incurred no new inference charges.

[Choosing among three frontier patches](three-frontier-patches.md) compares edit overlap with single models on xarray and Matplotlib, using individual evaluation reports to resolve a submission-summary discrepancy.
