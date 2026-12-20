# Can a public data series resolve disagreement between research reports?

Five published research agents estimated annual tourist arrivals for the same 13 Mediterranean countries. Checking a pool of OpenAI o3, Gemini and Qwen3-Max reports against a public World Bank series raised the exact score from the o3 incumbent’s 65 to 72 of 104 country-year cells. Direct lookup matched 99.

| Policy | OpenAI o3 / Gemini 3 Pro / Qwen3-Max | Gemini 3 Pro / Perplexity / Doubao |
| --- | ---: | ---: |
| Fixed first report | 65 | 28 |
| Second report | 28 | 20 |
| Third report | 43 | 24 |
| Two reports agree | 49 of 67 answered | 24 of 52 answered |
| Vote, then first available report | 65 | 28 |
| Select a report value confirmed by the series, otherwise keep the first report | 72 | 44 |
| Any report contains the reference (upper bound) | 72 | 44 |
| Use the public series directly | 99 of 103 available | 99 of 103 available |

The external check changed ten o3 answers. Seven became correct and three changed from one wrong value to another. In the Gemini-led group, 16 became correct and three changed to another wrong value. Neither group lost a reference match. Across all 140 available reference cells, o3 matched 88, its source-checked pool matched 98, and the public series matched 131. The corresponding Gemini-led figures were 37 and 58. Some reports themselves cite World Bank data, so agreement with the series can reflect a shared source.

## Scope

The primary panel covers 2013–2020. Each year has 13 country-specific arrival criteria in English task 120 of DeepResearch Bench II. Three earlier country-year references are absent, leaving 140 scored cells across 2010–2020. The archived reports give arrivals in whole thousands. The external check converts World Bank counts to thousands and rounds half up. Missing values abstain. The vote requires two equal numbers. Each panel uses the left-to-right order shown above to break ties. The external check was added after the initial voting comparison. Neither selector reads the expert reference. The Qwen report’s published PDF clips the 2020 column at the page edge and marks one earlier value as missing. The scorer uses the requested table as displayed.

These paired observations come from one tourism report request. Country-year values are correlated. The score measures agreement with this snapshot of the expert rubric. It does not grade the rest of the reports, the original citations or the cost of the research systems. Different source vintages or visitor definitions can change reported arrivals.

## Reproduce

Run the replay offline with Python 3.10 or newer from this directory.

```sh
python3 replay.py
python3 -m unittest test_replay
```

Each row of `observations.csv` uses arbitrary IDs for distinct numeric values within that row. Equal IDs mean equal values. An empty field means that source has no value. IDs have no meaning across rows. This preserves agreement and scoring without distributing the reports.

To regenerate the observations, download the files below into one directory, using the indicated local filenames. Regeneration also requires Poppler’s `pdftotext`. The archiver checks all five report files and the rubric by SHA-256. The exact 143 observations from World Development Indicators (including four missing values) are included in `arrival-series.csv` and verified by a canonical digest. The API snapshot was last updated December 16, 2026. A different series requires a new benchmark revision.

| Local filename | Source |
| --- | --- |
| `tasks_and_rubrics.jsonl` | [Ruizhe Li and DeepResearch Bench II contributors, pinned tasks and rubrics](https://github.com/imlrz/DeepResearch-Bench-II/blob/ca2d511449646318535fd88c00790f4e85f18a7f/tasks_and_rubrics.jsonl). Case 120 is attributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). |
| `GPT-o3-DeepResearch-120.docx` | [Archived OpenAI o3 report](https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-II-Dataset/blob/73c8b0010f6c63a13df52250561dd8c5a68d9612/GPT-o3-DeepResearch/idx-120.docx) |
| `Qwen-3-Max-DeepResearch-120.pdf` | [Archived Qwen3-Max report](https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-II-Dataset/blob/73c8b0010f6c63a13df52250561dd8c5a68d9612/Qwen-3-Max-DeepResearch/idx-120.pdf) |
| `Gemini3-Pro-DeepResearch-120.md` | [Archived Gemini 3 Pro report](https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-II-Dataset/blob/73c8b0010f6c63a13df52250561dd8c5a68d9612/Gemini3-Pro-DeepResearch/idx-120.md) |
| `Perplexity-Research-120.md` | [Archived Perplexity report](https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-II-Dataset/blob/73c8b0010f6c63a13df52250561dd8c5a68d9612/Perplexity-Research/idx-120.md) |
| `Doubao-DeepResearch-120.md` | [Archived Doubao report](https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-II-Dataset/blob/73c8b0010f6c63a13df52250561dd8c5a68d9612/Doubao-DeepResearch/idx-120.md) |
| Included `arrival-series.csv` | [World Bank WDI arrivals series, 13 countries and 11 years](https://api.worldbank.org/v2/country/ALB;BIH;HRV;CYP;FRA;GRC;ITA;MLT;MCO;MNE;SVN;ESP;TUR/indicator/ST.INT.ARVL?date=2010:2020&format=json&per_page=400) |

```sh
python3 archive.py /path/to/inputs > regenerated.csv
cmp observations.csv regenerated.csv
```
