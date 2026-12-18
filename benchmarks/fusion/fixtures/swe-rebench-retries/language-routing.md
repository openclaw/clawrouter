# Fit a single-call router from matched coding attempts

The router chooses one model before generation using the issue's programming language. Fit on labeled attempts from the model versions and agent setup you intend to use. The July table gained four solves on held-out repositories. Moving the same language assignments to a different benchmark, harness and pair of frontier releases lost seven solves.

## Fit and query

From this directory, export a table and query it without contacting a provider.

```sh
python3 language_route.py fit > routes.json
python3 language_route.py choose routes.json rust
```

The bundled July example prints `gpt-5.6-sol`. To fit your own pair, pass `--primary`, `--challenger`, `--issues` and `--attempts` to `fit`. The issue CSV needs `issue,repo,language`. The attempts CSV needs `issue,config,index,resolved`, with one 0/1 grade per model and draw and the same draw indices for both models on each calibration issue. If a `matched` column is present, each included grade must match its selected attempt. Keep evaluation repositories separate when measuring the table. The exported default and language overrides are model IDs. The caller owns inference and model availability.

Each issue contributes its mean difference in resolution across matched draws. The challenger gets a language when at least five issues span three repositories and its summed issue-level advantage is strictly positive. A tie, an unknown language or insufficient coverage selects the primary. The five-draw July fit assigned Java and Rust to GPT-5.6 Sol and retained Claude Opus 5 elsewhere. No second attempt is purchased by the routing rule.

## Held-out July results

The primary test fit one table per held-out repository using every other repository. For the fixed split, an even first byte of the SHA-256 of the exact repository name assigned it to training and an odd byte to evaluation. These rules and the pooled-language control were frozen before examining results by language. Earlier experiments had examined aggregate outcomes on the same cohort. A secondary owner check grouped repositories by the lowercase owner before the slash and repeated both exclusions.

| Holdout, run 0 | Issues | Assigned GPT | Opus solo | GPT solo | Language route | Rescues / regressions vs Opus |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Each repository | 111 | 46 | 70 | 68 | 74 | 8 / 4 |
| Fixed repository split | 55 | 34 | 38 | 39 | 41 | 7 / 4 |
| Each owner | 111 | 46 | 70 | 68 | 74 | 8 / 4 |
| Fixed owner split | 65 | 20 | 42 | 38 | 44 | 4 / 2 |

Across the five draw indices, repository-held-out routing resolved 74, 72, 72, 73 and 78. Opus resolved 70, 69, 67, 76 and 70. The totals were 369 versus 352 across 555 repeated issue-runs, with 37 rescues and 20 regressions. The pooled-language router chose only Opus on both repository splits. Run-0 summed recorded seconds fell from 129,822.768 for Opus to 85,551.661 for the language route. All July dollar charges were missing. The model releases differed in internal retries. These are elapsed durations of selected archived attempts, not a live measurement of request latency or savings in dollars.

## External transfer to SWE-bench Multilingual

Before reading the external outcomes, we froze the full July mapping. We applied the two family assignments to the February mini-SWE-agent v2.0.0a0 submissions from Opus 4.6 and GPT-5.2 (high). Java and Rust membership comes from the official harness repository maps. All other repositories retain Opus. We verified all 300 issue ID to repository joins against the official dataset. No July issue ID overlapped. This is a retrospective transfer to older releases.

| External slice | GPT choices | Opus solo | GPT solo | Language route | Rescues / regressions vs Opus | Opus cost | Routed cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All 300 issues | 86 | 216 | 200 | 209 | 7 / 14 | $198.89 | $191.55 |
| 288 issues in repositories unseen in July | 79 | 207 | 194 | 202 | 7 / 12 | $187.43 | $180.15 |

The frozen table saved $7.34 in historical charges on the full cohort and resolved seven fewer issues. The model generation, scaffold and issue distribution all changed. This study cannot isolate which change caused the loss. [Opus submission](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/multilingual/20260213_mini-v2.0.0a0_claude-4-6-opus/per_instance_details.json) · [GPT submission](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/multilingual/20260213_mini-v2.0.0a0_gpt-5-2-high/per_instance_details.json) · [Java repository map](https://github.com/SWE-bench/SWE-bench/blob/9f55b523b0bdd386513064e9a319096a75dd51dc/swebench/harness/constants/java.py) · [Rust repository map](https://github.com/SWE-bench/SWE-bench/blob/9f55b523b0bdd386513064e9a319096a75dd51dc/swebench/harness/constants/rust.py) · [Multilingual issue metadata](https://huggingface.co/datasets/SWE-bench/SWE-bench_Multilingual/tree/846e647b9f33c0b51b739d005d13d85493c9af09)

## Reproduce

Run `python3 language_benchmark.py` for all July folds and both controls. Save the two linked external submission files locally and add `--transfer opus.json gpt.json` to verify their digests and reproduce the transfer. Rebuild the attributed July issue metadata with `python3 collect.py /path/to/july-shards --issues`. The fixture README identifies the pinned shards and the CC BY 4.0 source of the projection. [July data and reproduction](README.md)
