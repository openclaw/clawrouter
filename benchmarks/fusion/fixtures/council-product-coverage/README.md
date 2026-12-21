# Can a research writer retain facts contributed by different large models?

Measure this using the public records for the December 6 revision of *An Inspectable LLM Council for Multi-Model Research Answer Aggregation*. Its three candidate reports are GPT-5.6 Sol, Gemini 3.8 Flash and Claude Opus 5. Direct fusion gives the original reports to a writer. Standard Council gives them to an analyst, then passes its written state to a writer. Both workflows request Grok 4.6. Separate the actual returned writer labels and count the two-stage workflow's extra work. [Paper](https://arxiv.org/abs/2604.02923v8) · [Author supplement](https://arxiv.org/src/2604.02923v8/anc) · [Data license and third-party terms](https://arxiv.org/src/2604.02923v8/anc/THIRD-PARTY-NOTICES.md)

Use all 16 Shopping/Product Comparison tasks for signed whole-answer scores. The fixed criterion panel comprises DRACO-007, 008, 069, 081 and 088: a workstation laptop, dryer, heat pump, podcast studio and camera. The laptop, studio and camera also appear in ClawRouter's earlier DRACO retrieval work. Freeze these cases and a coverage threshold of 3 out of 4 before reading the subgroup results. For positive-weight criteria, group by the number of candidate answers meeting the threshold. Compare how often each writer earns credit with no candidate support, retains credit available in just one candidate, or loses credit available in multiple candidates. A judge's credit cannot establish the source of a fact.

Use the publisher's signed whole-answer score, which includes penalties; keep it separate from the unweighted positive-criterion counts. Confirm input identity from the retained request bodies. Compare fixed candidates, both synthesis workflows, and the best achievable by choosing a whole candidate per task with hindsight. Compare the extra generation tokens the workflows use after the three common candidates. The historical study used a single primary judge per answer. Provider versions, extra calls and timing differ, so the archive cannot isolate the effect of inserting an analyst.

An additional control was identified in the supplement after computing the candidate-only summary. Include the Grok solo arm on the same questions and separate cases where its returned label matches the direct writer. This tests whether simply using the writer model without buying the three drafts explains the observed scores. The solo writer received the question alone. Its system instructions differed from the synthesis prompts.

## What happened

| Product comparisons | Tasks | Best fixed input (Claude) | Best whole input with hindsight | Solo Grok | Direct fusion | Two-stage Council |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 16 | 69.775 | 72.275 | 50.356 | 70.350 | 71.150 |
| Both synthesis writers returned the same label | 12 | 68.217 | 71.092 | 48.208 | **72.800** | 70.675 |
| Both synthesis writers and solo Grok returned the same label | 9 | 67.089 | 70.911 | 53.578 | **71.033** | 69.956 |
| Synthesis writers returned different labels | 4 | 74.450 | 75.825 | 56.800 | 63.000 | 72.575 |

Scores are means of the publisher's signed 0–100 rubric scores. Under matching labels, direct fusion scored above every individual input on ten of twelve tasks. The post-candidate work used 447,534 tokens for direct writing and 824,355 for analysis plus writing. The three archived input reports are common to both workflows, and their generation and evaluation are outside these token counts. On the four other tasks the Council writer returned `grok-4.6-build` and the direct writer returned `grok-4.6`. Pooling them reverses the sign of the Council-minus-direct mean. Task selection and returned labels co-vary.

On the nine tasks with all three Grok labels matched, direct fusion beat every individual model on seven. It averaged 3.944 points above Claude and 0.122 above the best whole input chosen per task with hindsight. It used 796,434 tokens end to end, including 470,324 for its candidates. Claude alone used 264,363, solo Grok 84,660 and two-stage Council 1,079,645. These are provider-reported token volumes across different models, not prices or elapsed time. The comparison does not control for giving a single model an equivalent generation budget.

| Number of candidates covering a positive criterion | Criteria in five product reports | Solo Grok credited | Direct writer credited | Council writer credited |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 23 | 2 | 1 | 2 |
| 1 | 19 | 5 | 7 | 15 |
| 2 | 34 | 22 | 28 | 30 |
| 3 | 80 | 74 | 79 | 80 |

All 19 single-candidate criteria belonged to tasks with matching returned writer labels. The analyst workflow retained more of those criteria. The full score also rewards partial credit and applies signed weights and penalties. Selecting the workflow by its mean total score can therefore give a different result from selecting it to retain facts covered by only one candidate. Newly credited criteria depend on the original judge's interpretation.

The supplement also includes a second judge (GLM 5.3 Flash) for four product comparisons. It ranked direct fusion below solo Claude on all four. Only DRACO-069 and DRACO-088 have matching labels across all three Grok runs and a second judge. On both, switching judges reversed the order between direct fusion and two-stage Council. On DRACO-088, direct fusion also moved from above to below solo Claude. The publisher supplied these four cases, so they cannot resolve the ranking on the other twelve. The per-task JSON names the archive arms C (Council), D (direct), G (solo Grok) and L (solo Claude).

## Reproduce

Download the authors' [v8 arXiv source archive](https://arxiv.org/e-print/2604.02923v8) once. Run `python3 replay.py submission.tar.gz` and `python3 -m unittest discover` from this directory with Python 3.11+. The archive is read in memory. The replay checks its SHA-256, verifies the checksum of each restored record it uses, compares candidate and analyst input text, and reproduces the five panels' scores from their actual judge requests and signed criteria. [Per-task results and token counts](results.json)

The source records and scores are by Shuai Wu, Xue Li, Zhijun Wang, Bolun Liu and Weilin Cai. The subgroup selection, recomputation and interpretation above are ClawRouter benchmark analysis. [Author data license](https://arxiv.org/src/2604.02923v8/anc/LICENSE-DATA) · [Third-party DRACO terms](https://arxiv.org/src/2604.02923v8/anc/THIRD-PARTY-NOTICES.md)
