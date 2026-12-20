# Can extra translations help two strong systems choose?

On 3,323 human-rated WMT26 segments, letting only the two highest-ranked systems supply the translation improved the four-model consensus by **1.04 cESA points** (95% source-document interval +0.45 to +1.67). The one-call language-direction route still scored **1.56 points higher**. The four submissions were GPT 5.5, Gemini 3.1 Pro, DeepSeek V4 Pro and GPT OSS 120B. The development split had 1,921 segments. The held-out split covered 276 source documents and 23 directions.

The [AlexandriaX system](https://arxiv.org/abs/2611.28857) distinguishes models allowed to supply a translation from models that contribute only evidence. On dialectal Arabic, the authors report higher macro spBLEU than their strongest complete candidate system. Our test uses that distinction with four different submissions, a character-level utility and human grading. It is a transfer test of the idea.

| Policy | Human score ↑ | Major spans ↓ | Changed vs direction | Improved / worsened / tied among changes | Candidate-segments |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed Gemini 3.1 Pro | 79.94 | .391 | 233 | 82 / 126 / 25 | 3,323 |
| Direction incumbent | 80.72 | .361 | 0 | — | 3,323 |
| Unrestricted consensus | 78.12 | .423 | 2,364 | 789 / 1,052 / 523 | 13,292 |
| Top two eligible, two evidence-only models | 79.15 | .380 | 1,979 | 662 / 864 / 453 | 13,292 |
| Development-calibrated, two evidence-only models | 80.72 | .361 | 0 | — | 13,292 dense, **3,323 with preflight** |
| Development-calibrated, third-ranked system as evidence | 80.46 | .364 | 483 | 167 / 218 / 98 | 9,969 |
| Better of the two eligible candidates by held-out human score | 85.51 | .265 | 1,023 | 1,023 / 0 / 0 | Hindsight only |

Each segment's two eligible systems are chosen by the published development-only language-direction priors. For each witness, subtract its character agreement with the incumbent from its agreement with the challenger. Positive mean difference selects the challenger. Ties preserve the incumbent. The unrestricted control uses the same symmetric character 1–6-gram F-score across all pairs. Compared with direction, the interval for the restricted consensus was −2.36 to −0.74. For the calibrated three-model policy it was −0.61 to +0.18. Uncertainty resamples source documents across their directions.

For calibration, fit the human score difference on development as the direction-specific expected challenger advantage plus a nonnegative coefficient times the observed agreement difference. The coefficient was **0.01158** with two witnesses and **22.55** with the single third-ranked witness. Since an agreement difference is at most one, the challenger cannot win when the incumbent's prior advantage is at least the coefficient. In that case only the incumbent needs to generate text. On the four-model policy, this check reproduced **all 3,323 dense choices** while eliminating 9,969 potential candidate-segments. On the three-model policy all three translations were still required. This saves work relative to dense execution of the same policy. The existing direction router already takes a single call.

## Reproduce or query the policy

Use the [pinned release and environment](README.md#reproduce-the-human-evaluation). Run these commands from this directory. The replay verifies data digests, development priors, fitted slopes and equality between dense and preflighted decisions.

```sh
python3 witnesses.py annotations.json 07-build_synthetic_references.py
python3 -m unittest test_witnesses
python3 witness_choice.py eng_Latn---deu_Latn
python3 witness_choice.py eng_Latn---deu_Latn --models three
python3 witness_choice.py eng_Latn---deu_Latn --models three --translations translations.json
```

The caller first receives a list of requested WMT system labels. Pass a JSON object mapping exactly those labels to translation strings to obtain the selected label. The default four-model policy requests only GPT 5.5 for the English→German example. No endpoint credentials are required. The released systems originally translated full documents, and the archive provides neither live latency nor billing. The segment counts describe a segment-by-segment implementation. Similarity to another candidate cannot, on its own, tell a router which meaning better preserves the source.
