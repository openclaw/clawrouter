# Can a research writer retain facts contributed by different large models?

Measure this using the public records for the December 6 revision of *An Inspectable LLM Council for Multi-Model Research Answer Aggregation*. Its three candidate reports are GPT-5.6 Sol, Gemini 3.8 Flash and Claude Opus 5. Direct fusion gives the original reports to a writer. Standard Council gives them to an analyst, then passes its written state to a writer. Both workflows request Grok 4.6. Separate the actual returned writer labels and count the two-stage workflow's extra work. [Paper](https://arxiv.org/abs/2604.02923v8) · [Author supplement](https://arxiv.org/src/2604.02923v8/anc) · [Data license and third-party terms](https://arxiv.org/src/2604.02923v8/anc/THIRD-PARTY-NOTICES.md)

Use all 16 Shopping/Product Comparison tasks for signed whole-answer scores. The fixed criterion panel comprises DRACO-007, 008, 069, 081 and 088: a workstation laptop, dryer, heat pump, podcast studio and camera. The laptop, studio and camera also appear in ClawRouter's earlier DRACO retrieval work. Freeze these cases and a coverage threshold of 3 out of 4 before reading the subgroup results. For positive-weight criteria, group by the number of candidate answers meeting the threshold. Compare how often each writer earns credit with no candidate support, retains credit available in just one candidate, or loses credit available in multiple candidates. A judge's credit cannot establish the source of a fact.

Use the publisher's signed whole-answer score, which includes penalties; keep it separate from the unweighted positive-criterion counts. Confirm input identity from the retained request bodies. Compare fixed candidates, both synthesis workflows, and the best achievable by choosing a whole candidate per task with hindsight. Compare the extra generation tokens the workflows use after the three common candidates. The historical study used a single primary judge per answer. Provider versions, extra calls and timing differ, so the archive cannot isolate the effect of inserting an analyst.

## What happened

| Product comparisons | Tasks | Best fixed family (Claude) | Best whole candidate chosen with hindsight | Direct fusion | Two-stage Council |
| --- | ---: | ---: | ---: | ---: | ---: |
| All | 16 | 69.775 | 72.275 | 70.350 | 71.150 |
| Same returned writer label | 12 | 68.217 | 71.092 | **72.800** | 70.675 |
| Different returned writer label | 4 | 74.450 | 75.825 | 63.000 | 72.575 |

Scores are means of the publisher's signed 0–100 rubric scores. Under matching labels, direct fusion scored above every individual input on ten of twelve tasks. The post-candidate work used 447,534 tokens for direct writing and 824,355 for analysis plus writing. The three archived input reports are common to both workflows, and their generation and evaluation are outside these token counts. On the four other tasks the Council writer returned `grok-4.6-build` and the direct writer returned `grok-4.6`. Pooling them reverses the sign of the Council-minus-direct mean. Task selection and returned labels co-vary.

| Number of candidates covering a positive criterion | Criteria in five product reports | Direct writer credited | Council writer credited |
| ---: | ---: | ---: | ---: |
| 0 | 23 | 1 | 2 |
| 1 | 19 | 7 | 15 |
| 2 | 34 | 28 | 30 |
| 3 | 80 | 79 | 80 |

All 19 single-candidate criteria belonged to tasks with matching returned writer labels. The analyst workflow retained more of those criteria. The full score also rewards partial credit and applies signed weights and penalties. Selecting the workflow by its mean total score can therefore give a different result from selecting it to retain facts covered by only one candidate. Newly credited criteria depend on the original judge's interpretation.

## Reproduce

Download the authors' [v8 arXiv source archive](https://arxiv.org/e-print/2604.02923v8) once. Run `python3 replay.py submission.tar.gz` and `python3 -m unittest discover` from this directory with Python 3.11+. The archive is read in memory. The replay checks its SHA-256, verifies the checksum of each restored record it uses, compares candidate and analyst input text, and reproduces the five panels' scores from their actual judge requests and signed criteria. [Per-task results and token counts](results.json)

The source records and scores are by Shuai Wu, Xue Li, Zhijun Wang, Bolun Liu and Weilin Cai. The subgroup selection, recomputation and interpretation above are ClawRouter benchmark analysis. [Author data license](https://arxiv.org/src/2604.02923v8/anc/LICENSE-DATA) · [Third-party DRACO terms](https://arxiv.org/src/2604.02923v8/anc/THIRD-PARTY-NOTICES.md)
