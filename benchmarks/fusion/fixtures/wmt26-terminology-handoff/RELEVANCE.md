# Selecting from a history that exceeds the prompt budget

WMT26's finance domain supplies 15 approved Chinese/English report pairs totalling 264,503 Unicode code points. We evaluated the request builder on all 53 reference-covered Chinese reports, which are distinct from the public sample documents. Each arm gets the same 80,000-character example budget except for the complete-pool diagnostic. The measured outcome is the presence of an annotated English term in any example translation that the caller sends. This does not grade model-generated translations. [Source release](https://github.com/wmt-conference/wmt26-terminology) · [Archived end-to-end generation comparison](FINANCE.md)

For the relevant-history arm we compute term frequencies on normalized source words and within-run Han character bigrams. Single Han characters also contribute a token when they form a run on their own. Inverse document frequencies are fitted on all example sources, including those with targets too long to fit individually. Rank by TF-IDF cosine similarity, admit whole pairs in that order while they fit, then restore the caller's original order. A fixed query norm is common to all candidates and cancels in the ranking. Ties use input order. Selection finishes before the evaluation annotations are loaded.

| Example selection | Annotated occurrences available (of 6,930) | Mean characters per report |
| --- | ---: | ---: |
| Relevant to current report | 5,060 | 75,478 |
| Original file order | 4,538 | 78,766 |
| Next report's selections, rotated cyclically | 4,012 | 75,478 |
| Closest-length alternative with the same pair count | 4,896 | Within 41 characters on average |
| All 15 reports | 5,480 | 264,503 |

The relevant selections produced 23 different sets across 53 reports. Each report had labeled terms. The average within-report gain over file order was 6.52 percentage points (95% paired document-bootstrap interval +2.69 to +10.76), with 33 wins, 12 losses and eight ties. Against the closest-length alternative the gain was 2.68 points (+1.31 to +4.15). We enumerate feasible subsets with the same pair count as the selected one, discard the original subset, minimize absolute character difference, and average all tied alternatives. A rotated panel gives a separate control with identical overall character and pair totals.

A second check used annotated terms actually found in their labeled English reference segments. Of 578 such occurrences absent from the entire unguided GPT prediction, the selected examples contained 298 versus 270 with file order. Of the 248 that then appeared in the published history-guided GPT prediction, the numbers were 187 versus 182. The extra available terms therefore include some missing from the baseline. These counts cannot establish that changing the caller's example selection would change a generated answer.

The English annotation field is `target`. Each occurrence is counted once when at least one chosen example target contains that complete form after NFC, case and whitespace normalization, with Unicode word boundaries. Repeated labels can be satisfied by the same example. Financial terminology often repeats across reports, and this study covers one language direction and domain. The CUNI-ÚFAL translation workflow used a separate sentence-alignment and selection procedure. Its quality scores cannot be attributed to this whole-pair caller. [System description, section 4.2](https://aclanthology.org/2026.wmt-main.120/)

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/relevant-history.py /path/to/cache --fetch
```

Use Node 22 or later and Python 3.10 or later with `sacrebleu==2.5.1`. The decision SHA-256 is `8d8cc4d23fd34ab8208bfaaf6aad96805476a1f97497d4e46820047204046497`.
