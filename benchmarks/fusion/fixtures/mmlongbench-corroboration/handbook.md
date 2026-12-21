# Does a quote on a relevant page justify replacing the 120B reader?

On 71 questions from university handbooks and prospectuses, requiring a peer answer to appear in a retrieved passage **tied Nemotron 120B at 66.98%**. It spent 154 reader responses versus 71 for Nemotron. The same plain peer vote previously tested on [financial reports](README.md) scored **69.14%** in 178 responses. That gain came from two wins and two losses of different sizes. Earlier, voting had lost 0.18 percentage points on financial reports.

| Method | Mean native credit | Reader responses |
| --- | ---: | ---: |
| Nemotron 3.5 Super VL 120B | 66.98% | 71 |
| GPT-4.1 | 52.16% | 71 |
| TeleMM2.0 | 58.21% | 71 |
| GPT-4o | 49.53% | 71 |
| Peer vote | 69.14% | 178 |
| Retrieved-passage mention | 66.98% | 154 |
| Mention anywhere in the document | 65.57% | 167 |

The retrieved-passage policy substituted three peer answers. One gained credit, one lost credit and one tied. Looking for a mention anywhere in the document substituted two answers and lost credit on one. Finding a phrase in a handbook is a weak test of whether it answers a specific question.

The corpus contains 11 selected PDF filenames and ten distinct contents. The two byte-identical handbooks contributed different questions. No repeated content-and-question key needed removal. Nine distinct documents had extractable text, and retrieval produced an eligible passage for 56 of the 71 questions. Giving each PDF content equal weight yields 65.98% for both the source check and Nemotron and 68.47% for voting. Descriptive 95% paired bootstrap intervals by unique PDF were −4.17 to +4.35 points for the source check and −1.21 to +6.48 points for voting. The 142 stored GPT item scores reproduced. No individual native grades were published for either newer model; the [financial-report comparison](README.md) checked their published cohort means with this scorer.

## Method and reproduction

The document names, readers, retrieval parameters and replacement rule were chosen before computing this cohort's outcomes. The four model result files are the same ones described in the financial-report replay. The [original PDFs](https://huggingface.co/datasets/yubo2333/MMLongBench-Doc/tree/2ff6aa9237fc777b6627dc57a486e9225ac5fb86/documents) are pinned by SHA-256 and size in the manifest. Poppler 26.10.0 extracted text with layout preserved. No OCR ran.

BM25 ranks 120-word windows with stride 80 on each page. Up to three passages sharing at least two informative question terms are eligible. The first reader is retained if no passage qualifies or if it contains that reader's candidate as a contiguous token sequence. Otherwise the first witnessed alternative from GPT-4.1, then TeleMM2.0, can replace it. If neither qualifies, the 120B answer stands. Bare numbers, short single words, generic failure strings, lists, answers copied entirely from the question and answers longer than 96 characters do not qualify. The selectors use the document, question and extracted candidates only. Gold evidence pages, answers, formats and grades are used only outside selection.

```sh
python3 -B benchmarks/fusion/fixtures/mmlongbench-corroboration/handbook.py CACHE --fetch
python3 -B -m unittest discover -s benchmarks/fusion/fixtures/mmlongbench-corroboration
```

The optional fetch downloads missing PDF contents once per digest. Later runs can omit it. As with the first cohort, no matched private-revision draws, inference cost or latency measurements are available.
