# Can peer agreement improve a 120B document reader?

On all 117 financial-report questions from 11 documents, NVIDIA Nemotron 3.5 Super VL 120B A12B scored **69.55%** native credit. An agreement-based panel with GPT-4.1 and TeleMM2.0 scored **69.37%** using **279** reader responses. The peers displaced the 120B answer 13 times. Three changes gained credit, four lost credit and six tied.

| Questions | Nemotron 120B | GPT-4.1 | TeleMM2.0 | GPT-4o | Peer vote | Panel oracle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Financial reports (117) | 69.55% | 62.65% | 58.54% | 51.88% | 69.37% | 78.26% |
| With table evidence (74) | 66.97% | 63.99% | 54.79% | 56.42% | 66.69% | 78.04% |

The gap to the oracle shows that a better answer sometimes existed. Agreement alone did a poor job of finding it. Giving each document equal weight, the panel scored 71.06% versus 71.40% for Nemotron. The descriptive 95% paired bootstrap interval for the question-weighted difference was −2.77 to +2.36 percentage points (5,000 draws resampling documents). The table subset includes questions that also use other evidence. All 117 Nemotron extractions were usable, so a missing-only fallback called just that reader.

## Evaluation contract

The roster and domain were fixed using the publishers' aggregate leaderboard before inspecting item-level predictions or grades. The three participating families have one archived answer each. Two readers are consulted first (Nemotron and GPT-4.1); disagreement or abstention calls TeleMM2.0. A tie prefers the incumbent. The replay verifies the same source selection as a full three-reader vote. All 117 questions would otherwise use 351 responses. These are simulated reader counts. Extraction itself used a separate model in the published pipeline and raw token costs, latency, and equally budgeted private revisions are unavailable.

The join checks question and document identity, gold, evidence and answer format across four [pinned public model result files](https://huggingface.co/datasets/OpenIXCLab/mmlongbench-doc-results/tree/d6887772fc6074be70101393442311b4866ef786). September 2026 Nemotron is a 120B-total, 12B-active model. The release also identifies GPT-4.1 (April 2025), TeleMM2.0 (January 2026) and GPT-4o (November 2024). The selection input is only the archived extracted answer from each system. The [source extractor](https://github.com/mayubo2333/MMLongBench-Doc/blob/d73f0dc0be7e0a2ff6a403d5fe65fcd96461f384/eval/extract_answer.py) takes the question and model response. The release does not independently attest every submitter's extraction implementation. Explicit unanswerability is a candidate answer. Missing output and extraction failure abstain. Ordered lists are compared as complete candidates. Units and punctuation remain significant in selection.

The [native grading rules](https://github.com/mayubo2333/MMLongBench-Doc/blob/d73f0dc0be7e0a2ff6a403d5fe65fcd96461f384/eval/eval_score.py) include percentage scaling, numeric tolerances, string edit credit and list matching. The local implementation uses literal parsing for lists. It reproduced all 234 stored GPT per-item grades. The two newer files omit item grades; their recomputed means matched both publishers' 117-item summaries within 1e-12. The reported system scores are means of native question credit. This study uses a different modality and cohort from the [multi-field screenshot transfer](../mega-records/transfer.md).

Place the four source JSON files under CACHE and run:

```sh
python3 -B benchmarks/fusion/fixtures/mmlongbench-corroboration/study.py CACHE
python3 -B -m unittest discover -s benchmarks/fusion/fixtures/mmlongbench-corroboration
```

The [university handbook transfer](handbook.md) tests the same panel and a question-conditioned source check against original PDFs.
