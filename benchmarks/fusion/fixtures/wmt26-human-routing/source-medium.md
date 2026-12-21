# Does the source medium help choose the translator?

Adding the source medium to the existing language-direction table **lowered human quality from 80.72 to 80.20** across 3,323 held-out WMT26 segments. The 95% document-resampled interval for the difference was −0.979 to −0.087 points. The extra grouping changed 471 choices, increasing the number of segments with a major error from 667 to 680. Each policy uses one submitted model per segment.

| Policy | Mean human score, 0–100 | Segments with a major error | Choices different from direction |
| --- | ---: | ---: | ---: |
| Fixed Gemini 3.1 Pro | 79.94 | 677 | 233 |
| Language direction | **80.72** | **667** | 0 |
| Source medium alone | 79.58 | 708 | 791 |
| Language direction and source medium | 80.20 | 680 | 471 |
| Language direction and organizer domain | 80.00 | 688 | 472 |

The model pool includes GPT 5.5, Gemini 3.1 Pro, DeepSeek V4 Pro and GPT OSS 120B. All policies fit the same 1,921 complete development items. The test set covers 276 distinct source documents. Group means shrink towards the broader prior using 30 pseudo-observations, as in the existing direction replay. An unseen subgroup inherits its broader choice. The primary comparison assigns choices before examining test scores. As a control, shuffling the combined policy's chosen models within each direction 200 times gave a mean of 80.38. These permutations preserve model usage and give a descriptive control, separate from the document bootstrap. [Existing split, filters and pinned sources](README.md)

| Displayed medium | Held segments | Direction | Direction and medium | Major-error flags, direction → combined |
| --- | ---: | ---: | ---: | --- |
| Text | 1,836 | 87.95 | 87.80 | 160 → 174 |
| Image | 843 | 67.53 | 66.45 | 303 → 291 |
| Audio or video | 644 | 77.36 | 76.53 | 204 → 215 |

Every held audiovisual segment belongs to the speech domain. All image segments belong to the social domain, which also has 95 text items. The source HTML identifies the medium presented to evaluators. It does not establish how each submitting system obtained its input, or separate modality from source genre. A major-error flag indicates at least one retained annotation with a major span. It measures a different property from average human quality.

## Incomplete panels

We froze both fitted tables and scored each additional held-out item with human grades for fixed Gemini and both routes' actual selections. **3,706 of 4,401** incomplete-panel items qualified. Direction scored 74.25 against 74.17 for direction plus medium (interval for combined minus direction −0.848 to +0.649). Fixed Gemini scored 72.59. The combined route had 1,162 flagged segments versus 1,167 for direction. Coverage depends on which systems have ratings. In the subset of 390 segments from 121 source documents absent from every complete panel, both routes made identical decisions.

Reproduce using the original annotation release and its digest-verified NumPy-based builder. No inference calls or media downloads are needed. Run from this directory.

```sh
python3 modality.py /path/to/annotations.json /path/to/07-build_synthetic_references.py
python3 -m unittest test_modality
```
