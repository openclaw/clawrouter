# Can two frontier patches preserve what each got right?

Three of 91 pairings improved on the better parent score on at least one metric while retaining the better score on all five. That comparison was fixed before opening merge outcomes. A supplementary check of individual observations found five merges that preserved every scored success of either parent and improved on each parent individually. The strongest standalone draft already matched the highest merged scores. There was no additional official solve on this issue. [OpenAPI discriminator issue](https://github.com/koxudaxi/datamodel-code-generator/issues/3070)

We used all five canonical submissions from each of three Nebius Spring configurations on the same issue. O denotes Claude Opus 5 high, S denotes GPT-5.6 Sol medium, and D denotes DeepSeek V4 Pro. D2 submitted an empty patch. The other fourteen each edited one production file relative to the same upstream revision. The archived issue text matched the public issue in every run. Their original agent configurations and generation costs differ. This post-grade study uses existing drafts and makes no inference calls.

Every pair used Git's three-way text merge with the unmodified parent file as its common ancestor. Conflicts abstained. We applied no manual hunk choices. All 49 clean pairs yielded distinct source bytes. Each resulting program ran twice on the native caller and matched-type panels, and once on all 313 registered pytest nodes. The 15 unambiguous caller cases were checked independently against their schemas. Five of those cases were withheld from the earlier repair prompts. Each of four additional matched pairs requires correct behavior with both integer and numeric-string tags.

| Pair family | Attempted | Clean | Improved on better parent scores (frozen) | Preserved union and improved on each parent (supplementary) |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek + DeepSeek | 6 | 6 | 1 | 1 |
| DeepSeek + Opus | 20 | 17 | 1 | 2 |
| DeepSeek + Sol | 20 | 17 | 1 | 1 |
| Opus + Opus | 10 | 0 | 0 | 0 |
| Opus + Sol | 25 | 7 | 0 | 1 |
| Sol + Sol | 10 | 2 | 0 | 0 |

D0/D3, D0/O2 and D1/S0 improved on both parents under the frozen comparison. D1 and S0 passed 10/15 and 11/15 valid callers. Their merge passed 12/15, retaining all 309 preservation checks and three of four registered targets. D1/O2 and O2/S2 additionally qualify under the supplementary comparison. They preserved the union of individual successes while tying the parents' best counts on each metric. All five merges passed exactly their parents' union on the scored observations.

Opus 0, a single draft, already scored 12/15 valid callers, four of five withheld, one of four matched pairs, three of four targets and 309/309 preservation. The maximum on each metric stayed the same after adding same-family merges or all 49 clean merges. The earlier nine Astra revisions had per-metric maxima of 14/15, 5/5, 4/4, 3/4 and 309/309, attained across different revisions. No merge exceeded either comparison baseline.

One independent DeepSeek draft, D4, handled two inline-composition callers that all ten Opus/Sol drafts missed. Relative to Opus 0 it also lost four valid callers and failed all four matched integer/string pairs. Whole-patch selection would inherit those losses. A complementary success is a reason to investigate a repair, with its preservation controls, before adopting it.

## Reproduce

From this directory, run the replay and tests with Python 3.10 or later. The report prints every pair that strictly covers the successful observations of both parents. A failed registered node in an input and a different failed node in a merge are compared by identity.

```sh
python3 -B pool_composition.py
python3 -B -m unittest test_pool_composition
```

To verify the merge results, place the pristine source file in `SOURCES/parent.py`. For each nonempty entry in `pool-composition.json`, locate the trajectory in the pinned Spring shards, extract its UTF-8 `model_patch`, and verify the patch hash. Apply its production edits to a separate copy of the pinned source and place the resulting parser file in `SOURCES/D0.py`, `SOURCES/O0.py` and so on. The command below checks every input hash, all 91 text-merge outcomes and the 49 clean output hashes.

```sh
python3 -B pool_composition.py --verify-sources "$SOURCES"
```

The data includes the SHA-256 of the sorted registered node IDs, each followed by one LF. Reuse the discriminator fixture for native checks, including the independent schema audit and the exact target/preservation split. These pairings reuse one selected issue, with no estimate of independent task accuracy or online choice quality. [Native discriminator replay](../swe-rebench-discriminator/README.md) · [Pinned upstream source](https://github.com/koxudaxi/datamodel-code-generator/blob/5dcbc09a9086febf62e92f11b88215584d3a5c45/src/datamodel_code_generator/parser/base.py)

The trajectory identifiers, patch fingerprints and derived records adapt Nebius SWE-rebench data under CC BY 4.0. [Spring configuration shards](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Dataset license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)
