# Does search improve a revision of the same news draft?

HalluCorrect published news-summary inputs and outputs labeled `results_llama` (internal evidence) and `results_llama_ddg` (DuckDuckGo evidence). The paper reports Llama 3.1 70B experiments. The archived response rows do not record the exact checkpoint, search snippets, pricing, or individual verification prompts. We evaluated the deposited outputs separately from the paper's aggregate Table 7. [Paper](https://aclanthology.org/2025.fever-1.9/) · [Pinned output directories](https://github.com/jvladika/HalluCorrect/tree/dc7872930001bb0cddbf486921123928f775ab76/data/output_results)

The input `summary` is the draft shown to the reviser. The output `original_text.full_text` stores the *reference* summary used for evaluation. Joining it as the draft would compare the wrong texts. Within each of the 91 splits we grouped the input and both output arms by identical reference and numeric label, checked multiplicities, and kept only singleton groups for paired scoring. Of 819 input IDs, 36 could be linked uniquely this way. We excluded the 783 ambiguous rows from the paired comparison. [Producer](https://github.com/jvladika/HalluCorrect/blob/dc7872930001bb0cddbf486921123928f775ab76/code/chain-of-verification/src/main.py#L87-L132)

| Matched drafts | Count | Blank internal outputs | Exact internal draft copies | Blank search outputs | Exact search draft copies | Recorded NLI entailment, internal / search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unique draft matches | 36 | 19 | 17 | 0 | 0 | 32.54 / 61.30 |
| Both arms returned text | 17 | 0 | 17 | 0 | 0 | 68.80 / 58.96 |

Across all 819 internal outputs, 395 were blank and the other 424 matched a possible input draft in their group. All 819 search outputs differed from all candidate drafts in their group. The 17 complete pairs are selected after observing output delivery. Including blanks reverses the direction of the NLI difference. Rewording and a change in the archive's judge score cannot establish that more factual errors were corrected. These files do not qualify a same-draft cross-family improvement.

## Reproduce

Run `python3 -B replay.py PATH_TO_UPSTREAM_GIT_DIR` against existing Git objects from the pinned HalluCorrect revision. The standard-library script reads just the three pinned directory trees, performs no inference, and prints aggregates. The [news inputs](https://github.com/jvladika/HalluCorrect/tree/dc7872930001bb0cddbf486921123928f775ab76/data/summedits-dataset/summedits/news_splits) and both output trees should be present. No summary or news text is copied into this repository.
