# Retry an explicitly empty primary patch

Start each SWE-bench Verified issue with Claude Opus. When its submitted patch contains exactly zero bytes, take one independent GPT attempt from the same release cohort. Otherwise keep Opus. A missing object in the listing, or an object that disappears or changes during a conditional read, leaves the primary in place. Other collection errors abort the replay snapshot update. The rule uses no public test results, attempt counts or evaluation labels. Historical submission costs cover every primary and every triggered fallback, including unsuccessful attempts.

| Cohort and split | Issues | GPT fallbacks | Opus solo | With fallback | Rescues / regressions | Solo USD | Additional USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| November initial | 239 | 2 | 176 | 176 | 0 / 0 | 176.85 | 6.05 |
| November replication | 261 | 6 | 196 | 197 | 1 / 0 | 183.77 | 11.41 |
| November total | 500 | 8 | 372 | 373 | 1 / 0 | 360.62 | 17.46 |
| February initial | 239 | 2 | 181 | 183 | 2 / 0 | 135.64 | 1.50 |
| February replication | 261 | 6 | 197 | 201 | 4 / 0 | 140.12 | 8.09 |
| February total | 500 | 8 | 378 | 384 | 6 / 0 | 275.76 | 9.60 |

November used Opus 4.5 and GPT-5.1 Codex. February used Opus 4.6 and GPT-5.2. Each pair used the same harness version within that cohort. The 261 replication issues were disjoint from the initial 239 within each cohort. Both releases cover the same 500 issues. We fixed the rule before checking the initial conditional outcomes and froze the replication before checking the remaining IDs. Previous studies had already examined aggregate outcomes on these submissions. The two-release total contains 16 fallback attempts and seven rescues. Triggers can repeat across releases. A nonempty wrong patch always passes through unchanged.

On the February cohort, choosing GPT after eight empty patches improved resolution from 75.6% to 76.8% and raised historical cost by 3.48%. Running both whole trajectories on all 500 would have cost $512.54. November gained one resolution for 4.84% additional cost. The replay itself incurred no model charges. These historical aggregates provide no paired same-model retry or live latency measurement.

## Does the rescue require another provider?

After observing the main result, we tested the other archived Opus generation on exactly the same eight fallbacks in each cohort. For February primaries, older Opus rescued the same six issues as GPT for $16.85 extra. GPT cost $9.60 extra. Among the 72 February issues where the original GPT and Opus outcomes differed, the empty-patch policy selected the successful model on 49. Always choosing Opus selected it on 43.

For November primaries, newer Opus rescued two issues for $17.24 extra. GPT rescued one different issue for $17.46. The newer Opus run did not exist at the time of the November submission. These are comparisons with another model and harness release. An independent second draw from the identical primary model remains unmeasured.

## Replay

Use the four pinned submission summaries linked in the [main comparison](README.md). The checked-in snapshot contains IDs of explicitly empty, missing or unverified primary patch objects. All 1,000 primary observations were available.

```sh
python3 empty_patch.py opus.json gpt.json opus-feb.json gpt-feb.json
```

Add `--collect` to regenerate the snapshot from public submission objects. The collector lists the two primary submissions and verifies zero-size entries with a conditional read. The SWE-bench harness writes the submitted model patch before running tests. Only labels for the selected historical attempts enter the final score. [Harness source](https://github.com/SWE-bench/SWE-bench/blob/02e7a74ffd0b707aab73d203fe87bdc7c76afc8e/swebench/harness/run_evaluation.py#L288-L293) · [November primary](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_claude-opus-4-5-20251101/metadata.yaml) · [February primary](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus/metadata.yaml)

## Start with GPT-5 mini or use it for the retry

The February GPT-5 mini submission used the same agent version and 500 issues as the two frontier submissions above. Its 22 present, zero-byte patches were confirmed by conditional reads before comparing donor outcomes. We froze both fallback directions and both frontier donors for this extension. Every attempt is charged at its published cost, including unsuccessful retries.

| Policy | Second attempts | Solved / 500 | Recovered / lost vs first model | Extra historical USD | Total historical USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-5 mini alone | 0 | 281 | — | 0 | 23.60 |
| Mini then GPT-5.2 high | 22 | 297 | 16 / 0 | 14.30 | 37.90 |
| Mini then Opus 4.6 | 22 | 296 | 15 / 0 | 17.12 | 40.73 |
| GPT-5.2 high alone | 0 | 364 | — | 0 | 236.78 |
| Opus 4.6 alone | 0 | 378 | — | 0 | 275.76 |
| Opus then mini | 8 | 380 | 2 / 0 | 0.52 | 276.28 |
| Opus then GPT-5.2 high (existing comparator) | 8 | 384 | 6 / 0 | 9.60 | 285.36 |

Mini followed by GPT-high gained six solves on the initial 239 issues and ten on the remaining 261. Mini followed by Opus gained six and nine respectively. Mini as the retry for Opus gained zero and two. These are independent saved attempts, one per model and issue. The rule can schedule a retry before grading because it only inspects the first patch. The cost totals exclude orchestration overhead. It misses failures in nonempty patches.

On a real SWE-bench prediction file, the `plan` command in `scripts/fusion-swe-patch-fallback.mjs` prints IDs with an explicit null or empty-string patch. A runner must execute those retries. The `apply` command then assembles the final predictions. The offline comparison below triggers only on a present archive object verified to contain zero bytes and uses published outcome summaries for scoring. The optional collection flag refreshes only the mini snapshot; the two frontier sources reuse the pinned February inputs above.

```sh
python3 -B mini_fallback.py mini-feb.json opus-feb.json gpt-feb.json
python3 -B mini_fallback.py mini-feb.json opus-feb.json gpt-feb.json --collect
```

Use the [same-release GPT-5 mini submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-mini) for the first file.
