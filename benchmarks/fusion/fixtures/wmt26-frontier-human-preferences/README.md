# Do large judges pick the better frontier translation?

On 136 English-source speech segments rated by people, selecting between GPT 5.5 and Gemini 3.1 Pro with the reference-free COMETKiwi22 evaluator averaged **74.56/100**. Fixed GPT averaged **73.62**, fixed Gemini **71.43**. The 95% source-document bootstrap interval on the +0.94 difference against GPT runs from −1.15 to +3.14. The same selector finished below fixed Gemini on software and news. These are archived answers and evaluator outputs from the [WMT26 evaluation release](https://huggingface.co/datasets/wmt/wmt26-mteval-data/tree/99e33155f88540c0c2855b810e42d5f3eab63fe7).

| Domain | Paired human items | GPT 5.5 | Gemini 3.1 Pro | COMETKiwi22 | GPT-5.6 Sol | GPT-5.6 Terra | Two evaluators must agree |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Software | 215 | 78.72 | 83.77 | 81.14 | 79.23 | 79.16 | 83.72 |
| News | 215 | 79.28 | 84.66 | 83.13 | 80.42 | 79.60 | 85.06 |
| Speech | 136 | 73.62 | 71.43 | 74.56 | 73.69 | 74.25 | 72.17 |
| Social | 225 | 65.53 | 67.61 | 66.38 | 65.98 | — | 67.57 |

The individual evaluators keep GPT on a tied or missing judgment. Both GPT-5.6 evaluators used medium reasoning. The last column starts from Gemini, the stronger fixed worker on the software calibration sample, and selects GPT only when Sol and COMET both strictly prefer it. On the previously unopened social domain, that rule switched 22 of 225 rated items. Its difference versus Gemini was −0.04, with a document-clustered interval of −0.28 to +0.14. Sol supplied comparable scores on 63 of those items. The report also compares both individual evaluators with the same Gemini default. On news, for example, Sol alone with that default scored 85.17.

The scorer separates model switches from changes to the delivered text. On software, Terra switched models 14 times and changed 10 translations. Keeping the anchor grade on identical text gives 79.21 instead of the submitted-system score of 79.16.

Coverage matters. On speech Sol and Terra each supplied paired scores for only 35 of 136 rated frontier items. On those 35, the original GPT, Gemini and Terra-selected means were 80.00, 77.00 and 82.43. The all-item result includes the first-model fallback on the remaining 101. On the GPT OSS 120B/GPT 5.5 scale control, using GPT 5.5 directly outscored the initial COMET selector in every domain. On the social transfer those means were 72.00 and 59.82; unanimity retained GPT 5.5 on all 55 rated items. The full report includes both model pairs, missing scores, fixed workers, random selection and the hindsight ceiling.

## Compare an actual four-model ensemble

Wayfinder combines four API-generated document translations, ranks candidates, chooses or rewrites an answer, and checks the result. Its authors report a **65.37% automatic weighted document win rate** against GPT-5.5. The release also contains Wayfinder's submitted translations and separate human segment ratings. Across 1,767 English software segments with both systems present, only 134 had a joint human rating for Wayfinder/GPT and 218 for Wayfinder/Gemini. [Wayfinder paper](https://aclanthology.org/2026.wmt-main.78/) · [Human evaluation release](https://github.com/wmt-conference/wmt26-general-mt/releases/tag/humeval)

| Human comparison | Wayfinder | Fixed worker | Wayfinder wins / ties / losses | Source families |
| --- | ---: | ---: | ---: | ---: |
| GPT 5.5 | 91.34 | 88.99 | 28 / 86 / 20 | 3 |
| Gemini 3.1 Pro | 79.77 | 78.67 | 58 / 90 / 70 | 4 |

These are different matched subsets. They cannot rank GPT and Gemini against one another. Wayfinder's outputs were produced by the external system. This comparison measures neither ClawRouter generation nor live cost. In particular, an individual segment score does not establish that an entire localization catalog is ready to use.

## Reproduce

Run `python3 -m unittest test_score` and `python3 score.py` in this directory. The fixture contains 1,413 paired human observations, with hashed item and source-family identities, human grades and evaluator preferences. Items can participate in more than one comparison. [Study decisions in order](protocol.md)

To rebuild, use Python 3.12 with PyArrow 26.0.1 and run `python3 build.py /path/to/wmt26-grand.parquet /existing/output`. The builder verifies the SHA-256 of the [pinned Parquet](https://huggingface.co/datasets/wmt/wmt26-mteval-data/blob/99e33155f88540c0c2855b810e42d5f3eab63fe7/wmt26-grand.parquet). It projects official English-source segments and averages scores within each item only when both systems appear on the same annotation screen. Only nonblank paired outputs qualify. Evaluator preferences use finite archived scores without a reference, never the human annotation. Ties and missing scores remain distinct. All-item coverage is recorded before restricting to paired human grades.

The source study read column ranges at that revision and used a second implementation to compare all summarized scores and coverage. These evaluations would require both candidate outputs and the chosen evaluator(s) in a live system. Inference latency, price, same-model repeated samples, and counterfactual outcomes from a different prompt are unavailable. [Sol model card](https://github.com/wmt-conference/wmt26-mteval/blob/0b6f642da304f05cf0bf6c04f041a71bef7c0bf9/tasks/model_cards/task1/baselines/task1/gpt_56_sol_medium_no_ref_task1/model_card.json) · [Terra model card](https://github.com/wmt-conference/wmt26-mteval/blob/0b6f642da304f05cf0bf6c04f041a71bef7c0bf9/tasks/model_cards/task1/baselines/task1/gpt56_terra_no_ref_task1/model_card.json)
