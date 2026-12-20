# Translation history, extracted dictionaries and their combination

CUNI-ÚFAL released three GPT-5.6 Sol workflows for WMT26. The history workflow supplies approved bilingual examples as successive user and assistant turns. The dictionary workflow first asks the same backbone to extract terminology, checks the source evidence and supplies the resulting terms with each relevant document. The hybrid supplies both. All three share byte-identical no-term predictions in the four domains tested here. The authors used temperature 0.2 and medium reasoning effort. Amazon also released its Claude Opus 4.8 workflow with and without sample access. [CUNI-ÚFAL, sections 4.2 and 5.2](https://aclanthology.org/2026.wmt-main.120/) · [Amazon TARL](https://aclanthology.org/2026.wmt-main.119/)

## Fixed workflows on fresh text

Within each language we excluded paragraphs containing any organizer-flagged sample segment or any complete public source example from either domain at a Unicode word boundary after NFC and whitespace normalization. All eight submissions aligned on the organizer's paragraph delimiter. Each document with fresh reference text received equal weight. The wholly sample-free subgroup contains only documents with no such overlap anywhere. Scores are document-average chrF2.

| Language and cohort | Documents / fresh paragraphs | GPT unguided | GPT dictionary | GPT history | GPT hybrid | Claude unguided | Claude with samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Spanish→Basque, all | 63 / 3,313 | 77.714 | 78.433 | 79.536 | 79.573 | 76.253 | 76.190 |
| Spanish→Basque, wholly sample-free | 11 / 123 | 77.807 | 77.644 | 79.512 | 78.387 | 77.152 | 75.754 |
| English→Polish, all | 10 / 24 | 73.982 | 75.488 | 75.805 | 75.788 | 75.228 | 74.461 |

In Basque, history gained +1.822 over unguided GPT (95% paired document bootstrap +1.279 to +2.358). On the 11 wholly sample-free documents it gained +1.705 (+0.270 to +3.187). The hybrid changed the all-document score by +0.037 versus history (−0.375 to +0.452). Dictionary, history and hybrid realized 2,316, 2,195 and 2,235 of 3,171 annotated inflected occurrences respectively. The relative order changes with the measure of quality.

In Polish, history gained +1.823 over unguided GPT (+0.906 to +2.751), with nine wins across ten documents. Hybrid gained +1.806 (+0.070 to +3.120) and changed the score by −0.017 versus history (−1.448 to +1.447). Hybrid and dictionary each realized 105 of 142 annotated occurrences, history realized 101 and unguided GPT realized 80. None of the 13 original Polish documents was wholly sample-free. Three engineering documents had no fresh paragraphs left, and 20 of the 24 graded paragraphs came from the medical domain.

## What the caller reproduces

The study's approved pairs fit its 80,000-character budget in full on all four domains. The replay runs this repository's request builder on every source document and asserts that all expected user/assistant example turns have the original text and order, followed by the original source. This verifies the example portion of 76 requests. The published systems used their own instructions, document validation and possible retries. The released generations do not give matched per-request token usage, latency, human ratings or dollar cost for this caller.

| Example pool | Complete pairs | Source plus target Unicode characters |
| --- | ---: | ---: |
| Machine-tool, Basque | 80 | 26,629 |
| Railways, Basque | 81 | 34,487 |
| Mechanical engineering, Polish | 214 | 63,584 |
| Medical, Polish | 70 | 26,493 |

## Reproduce

Use Node 22 or later and Python 3.10 or later with `sacrebleu==2.5.1`. The runner fetches missing inputs on request and verifies byte counts and Git blob IDs. Identical release blobs can be read from one cached copy. The JSON output gives paired 2,500-draw intervals, score and term counts per domain, blank candidate counts, and the wholly sample-free subgroup.

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/history.py /path/to/release-cache --pair eseu --fetch
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/history.py /path/to/release-cache --pair enpl --fetch
```

The [two-example retrieval comparison](BITEXT.md) evaluates a shorter prompt and reports term availability. The archived gains above belong to the full-history workflow.

The [Chinese→English finance transfer](FINANCE.md) covers the fifth domain, where the example pool exceeds the character budget.
