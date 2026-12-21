# Which apparent agreements deserve another call?

On two archived transfer cohorts, direct Mixtral 8x22B and Palmyra Creative 122B agreed on 1,507 valid answers. They were both wrong on 114 of them. A vote that escalates only on disagreement delivers those errors even if a third model could answer correctly. This study tests whether the original answers themselves identify agreements worth reviewing.

Reuse the [officially graded cohorts and disagreement policy](DEFERRED.md). On a disagreement or missing initial answer, the existing policy asks reasoning-prompted Palmyra to decide. On agreement, flag a case when either direct response has mentioned at least two distinct allowed parenthesized labels. This flag is available before accessing a reference or a third response. For flagged cases, request one independent response and deliver its valid choice, retaining the agreed choice on abstention. “Independent” here means that the reviewer receives the question without either direct answer.

| Policy | Science correct / 998 | Calls | Estimated tokens | Everyday correct / 1,000 | Calls | Estimated tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed reasoning-prompted Palmyra | 922 | 998 | 508,217 | 842 | 1,000 | 551,373 |
| Stop on all agreements | 928 | 2,212 | 426,380 | 849 | 2,275 | 581,736 |
| Review flagged agreements with DeepSeek-R1 671B | 925 | 2,275 | 473,532 | 850 | 2,312 | 617,441 |
| Review flagged agreements with reasoning-prompted Palmyra | 929 | 2,275 | 456,126 | 856 | 2,312 | 603,615 |
| Review every agreement with DeepSeek-R1 | 911 | 2,994 | 953,124 | 813 | 3,000 | 1,162,244 |

On science the flag found seven wrong agreements in 63 reviews, compared with three in a hash-selected control of 63. On the everyday tasks it found 12 in 37, compared with two in 37. Each control matches review counts within each workload. Finding an error-prone subset and having a model that can correct it are separate requirements.

The primary DeepSeek reviewer missed the prespecified screen of a net gain on both transfers. The prespecified Palmyra comparison rescued three and lost two on science (paired exact McNemar p = 1.0). It rescued seven and lost none on the everyday tasks (p = 0.015625). It cost 37 extra model calls and 21,879 estimated tokens for those seven corrections. A supplementary control using the same Palmyra reviewer on the hash-selected subsets scored 925 and 848. That control was added after inspecting the original comparisons. The p-values are unadjusted and the cohorts had been used in prior policy studies. [Paired outcomes, controls and workload breakdown](agreement-observations.json)

For independent confirmation we checked the 16.3 MB full-test release. It contains 1,572 previously unseen, uniquely matched science questions and 11,163 everyday questions, but ships no model responses. It contributes zero scored panels. The aggregate results above use archived generations and source token estimates. The flag requires free-text model answers with parenthesized option mentions. A strict JSON label alone cannot supply it. No production default changed. [Full-test artifact](https://huggingface.co/datasets/ulab-ai/FusionBench/tree/3ccab4823df6c633891fec42aad74e75495f2f8b/full_test)

## Reproduce

Use the [existing cache layout](DEFERRED.md) and add the pinned full-test Parquet as `full-test.parquet`. The script verifies source checksums, excludes previously encountered questions, and uses the public choice CLI for the underlying disagreement decisions.

```sh
uv run --no-project --with duckdb==2.0.1 python agreement_audit.py "$CACHE"
```

To check the public free-text planner and its sparse apply phase against every archived decision, run `python check_agreement_cli.py "$CACHE"` in this directory with DuckDB available.
