# Does a chart reader transfer to a different workload?

A field router fitted on 3,990 descriptive CharXiv questions earned **68.16% mean native credit** on 123 MEGA-Bench chart questions. A fixed Gemini 1.5 Pro earned **71.84%**. Only one destination question matched a source field. The other 122 used the original Claude fallback.

| Evaluation | Questions | Fixed Claude | Fixed GPT | Fixed Gemini | Field router | Perfect-only fit | Per-answer oracle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen CharXiv profile | 123 | 68.16% | 62.30% | 71.84% | 68.16% | — | 82.67% |
| Within-task reserved tail | 26 | 69.49% | 64.20% | 74.91% | 74.72% | 70.13% | 84.66% |
| Leave one domain out | 123 | 68.16% | 62.30% | 71.84% | 67.18% | 62.32% | 82.67% |

Each row compares one historical answer per question. The oracle picks the highest-scoring released answer after grading. It describes the sample's headroom. The repeated-measure experiments in [Why LLM Routing Is Hard](https://arxiv.org/abs/2612.26120) explain why one set of such answers cannot establish reproducible specialization.

## Inputs and splits

The pinned MEGA-Bench release contains rule-graded outputs from Claude 3.5 Sonnet 0620, GPT-4o 0513 and Gemini 1.5 Pro 002. The source and destination share model family labels. Snapshot parity between releases is unverified. The join checks the task context, image references, question, target and identifiers across all three releases. The 123 questions reference 189 distinct image paths. Only image-path hashes leave the join, and the selector never reads them. They serve solely to remove shared images from calibration. Matching paths cannot detect the same chart saved under another name. [MEGA-Bench results](https://github.com/TIGER-AI-Lab/MEGA-Bench/tree/90189587ec38576002bb3202c56975523b9df25c/megabench/results/paper_results_converted) · [CharXiv calibration](../charxiv-frontier-consensus/field-routing.md)

The source transport uses a manual annotation of question intent. Only one FigureQA question explicitly requests a Boolean line intersection, corresponding to CharXiv field 11. This replay assumes callers can supply such a field. It measures no automatic classification or live latency.

For local calibration, the last fifth of each task in official query order is held out, rounding up. Purging three calibration questions that share images with any held row leaves 94 training and 26 evaluation examples. Partial credit occurs in 264 of 369 released scores. Keeping that credit during fitting beat the perfect-only comparator by 4.59 points on the tail. It gained on two held questions and lost on five compared with fixed Gemini. Equal task weights give 74.57% for native fitting and 74.68% for fixed Gemini.

Six additional folds hold out electricity (three tasks together), traffic, humidity, exchange rates, general chart VQA and FigureQA. The local router fits a coarser task intent using the other domains. Task groups called “estimate” in the release include next-interval predictions as well as average humidity. Each objective fits its own global fallback for unseen intents. There were 81 covered questions. Fixed Gemini also won every global calibration fold. These coarse groups and small ordered test sets limit generalization. No tested router beat the strongest fixed reader here.

## Reproduce

On Node 24 and Python 3, supply cache directories outside the checkout. Fetch missing files once. Subsequent runs can omit `--fetch`.

```sh
set -o pipefail
fixture=benchmarks/fusion/fixtures/mega-chart-transfer
python3 -B "$fixture/inputs.py" "$MEGA_CACHE" "$CHARXIV_CACHE" --fetch | node "$fixture/replay.mjs"
```

The report includes per-model call counts, task-balanced and micro scores, fold sizes, paired improvements and regressions against the strongest fixed reader. All inference in this comparison comes from the original releases.
