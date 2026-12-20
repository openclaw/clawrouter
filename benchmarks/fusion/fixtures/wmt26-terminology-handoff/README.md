# GPT and Claude with the same glossary

Giving CUNI-ÚFAL’s GPT-5.6 Sol workflow the correct glossary raised its mean document chrF2 from **77.74 to 78.13** across 73 Spanish→Basque documents (paired bootstrap difference +0.39, 95% interval +0.03 to +0.75). Handing its translation to Amazon’s Claude Opus 4.8 workflow when literal terms were missing **lowered the score to 77.57**. More dictionary forms appeared, but fewer of the inflected forms annotated in context survived. The corpus contains original document submissions for both systems under correct-glossary, distractor-glossary and no-glossary conditions. [Organizer findings](https://aclanthology.org/2026.wmt-main.51/) · [CUNI-ÚFAL system](https://aclanthology.org/2026.wmt-main.120/) · [Amazon TARL system](https://aclanthology.org/2026.wmt-main.119/)

| Workflow | Reference chrF2 ↑ | Literal source-term/document pairs covered (of 1,328) | Annotated inflected occurrences covered (of 3,431) |
| --- | ---: | ---: | ---: |
| GPT, no glossary | 77.74 | 582 | 2,409 |
| GPT, distractor glossary | 77.74 | 575 | 2,340 |
| GPT, correct glossary | **78.13** | 718 | **2,616** |
| Claude, no glossary | 77.09 | 574 | 2,266 |
| Claude, distractor glossary | 75.64 | 586 | 2,205 |
| Claude, correct glossary | 77.32 | 928 | 2,378 |
| GPT → Claude, literal glossary handoff | 77.57 | 878 | 2,440 |
| Claude → GPT, same handoff | 77.31 | 932 | 2,379 |

A source term is applicable when the caller finds the complete phrase. Any approved target alternative satisfies that source entry. If GPT misses any applicable term, request Claude. Replace the first document only when the peer retains all its covered source terms and adds coverage. Ties stay with the first worker. The proper-glossary handoff requested **71 extra document outputs** and selected Claude on 49. Its change relative to fixed GPT was −0.56 chrF2 (−0.94 to −0.22). On 41 automotive documents the difference was −0.54, and on 32 energy documents it was −0.59. The reverse policy called GPT on 66 documents and switched three. These counts represent workflow invocations; each submitted workflow can make multiple model calls internally.

Using an unrelated glossary solely to select between the same two proper outputs switched ten documents and scored 78.02. Selecting individual paragraphs by the proper glossary switched 449/2,425 paragraphs and scored 77.78 (−0.35 versus GPT, interval −0.59 to −0.14). This reuses two complete document submissions. The archive does not measure the price, latency or coherence of running each paragraph independently. There is no repeat sample of the same workflow under identical conditions. The glossary comparison changes the information available during generation; the handoff comparison changes whose output is returned.

## Reproduce

Use Node 24+, Python 3.10+ and sacreBLEU 2.5.1. From this directory, point the replay at a local cache directory. The optional fetch reads the 18 listed organizer blobs, about 7.2 MB total, and verifies their Git object IDs. Omit the flag for a fully offline run. No weights or inference provider are required.

```sh
python3 replay.py /path/to/terminology-release --fetch
```

The selector sees the competitor-facing source, glossary and candidates. It fingerprints all choices before loading either domain’s unified evaluation file. The candidate paragraph counts match the released sources in all six arms. All 73 documents have references; 2,420/2,425 paragraphs have usable references. We join only reference-covered paragraphs on both sides and compute sacreBLEU character chrF2 per document, weighting documents equally. Intervals resample source documents 2,500 times with seed 45207. This differs from the organizer’s corpus-level chrF++.

The additional surface measure counts occurrences of each annotated inflected target form in its corresponding hypothesis paragraph, capped by its annotation count. Different overlapping forms can share characters. The reference itself realizes 3,392/3,431 under these exact boundaries. The count is a diagnostic of surface agreement. It cannot grade meaning, resolve inflectional alternatives, or substitute for the organizer’s lemmatized term metric. No systematic human preference scores for these specific handoffs were released. [Official task and data](https://www2.statmt.org/wmt26/terminology.html) · [Query the local caller](../../../../docs/fusion-product-terminology.md)

[Compare the Qwen/Latxa-70B specialist with frontier translation workflows on the same Basque documents](SPECIALIST.md).
