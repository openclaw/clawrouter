# How often does a second run of the same model help?

An oracle that can see which patch passed will usually improve when it gets a second candidate. To measure the contribution of switching models, give the stronger single model a second attempt too.

The [published repeated-run data](https://huggingface.co/datasets/ASSERT-KTH/agentic-evals-artifacts/tree/5db0c4b69382d160a313d7ceaded915398c63e13) includes ten temperature-zero nano-agent runs of Devstral 2 and ten of DeepSWE-Preview on the same 22 SWE-bench Verified xarray issues. The table gives each issue equal weight. Every submitted attempt counts, including 47 empty patches in 440 attempts. [On Randomness in Agentic Evals](https://arxiv.org/abs/2602.07150)

| Candidate supply | Fraction solved |
| --- | ---: |
| Devstral 2, one run | 72.73% |
| DeepSWE-Preview, one run | 18.18% |
| Two distinct Devstral runs, perfect choice | 78.59% |
| One Devstral and one DeepSWE run, perfect choice | 74.41% |
| Two distinct DeepSWE runs, perfect choice | 25.76% |

Two Devstral attempts had a **4.18 percentage point** advantage over one of each at the same attempt count. Actual routing requires a way to recognize a correct patch. Attempt cost and wall time were not matched. This is one repository and one model pairing with a large difference in individual solve rates. It does not estimate the same-model baseline for Claude and GPT.

A second comparison uses a signal available before grading. Keep the first patch if it is nonempty, otherwise accept the second model's patch. Starting with DeepSWE and falling back to Devstral this way raised the solve rate from 18.18% to 31.36%, invoking Devstral on 20.91% of attempts. Devstral alone still solved 72.73%. Starting with Devstral triggered a fallback on only one of 220 attempts. We examined this policy after counting the empty patches.

## Reproduce the comparison

[xarray-repeated-runs.csv](xarray-repeated-runs.csv) contains one row per issue. Each model column lists outcomes in `run_0` through `run_9` order: `S` resolved, `F` unresolved, `E` empty patch. The upstream groups are `nano-agent-mistral_devstral-2512__temp0` and `nano-agent-agentica-org_DeepSWE-Preview__temp0`. Each run's evaluation-summary JSON supplies `submitted_ids`, `resolved_ids`, `unresolved_ids` and `empty_patch_ids`. All 22 issues appear in all 20 submission lists.

For an issue with `d` Devstral and `s` DeepSWE successes, the two-Devstral ceiling is `1 - (10-d)*(9-d)/90`. The mixed ceiling is `1 - (10-d)*(10-s)/100`, averaging all 100 cross-model pairs. Pairing by run index instead gives 73.64% across issues. For the deployable fallback, if `e` of the ten first-model runs returned empty patches, add `(e/10)*(d/10)` to the DeepSWE single-run rate on that issue. Average the resulting per-issue rates.

The [scientific patch agreement study](../scientific-patch-consensus/README.md) replays a chooser that sees only production edits on 53 other issues.
