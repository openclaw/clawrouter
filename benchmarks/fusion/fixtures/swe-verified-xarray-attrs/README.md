# Does another model help preserve xarray metadata?

The two public reports behind [xarray PR 4687](https://github.com/pydata/xarray/pull/4687) ask whether array metadata can survive a call to `xr.where`. The added upstream test distinguishes the condition and the two data operands by tagging all three. Both archived frontier repairs choose the expected data operand. They disagree when only the condition carries metadata.

| Implementation | Upstream regression | Eight additional policy probes |
| --- | --- | ---: |
| Original xarray parent | Fails | 2/8 |
| Upstream change | Passes | 6/8 |
| Claude Opus 4.6 patch | Passes | 6/8 |
| GPT-5.2 high patch | Passes | 8/8 |

The additional probes exercise explicit and global settings, overrides, and one possible source of metadata at a time. The condition-only cases reward preserving that metadata when both choices are scalars. The upstream implementation intentionally takes metadata from the true operand and misses those two probes. The counts describe a product preference. The three separately printed observations show defaults and conflicting metadata without scoring them. The fixture exercises one function and does not run the full SWE-bench evaluation.

## Reproduce a row

Use Python 3.11 with NumPy 1.24.4, pandas 1.5.3, packaging and setuptools. Start each comparison with [the same xarray parent](https://github.com/pydata/xarray/tree/d3b6aa6d8b997df115a53c001d00222a0f92f63a). Its `xarray/core/computation.py` has SHA-256 `440ed45b12aa47e5c36afc1658fa94949b660f2d3f437d6ce619d299d7009053`. To measure a candidate, apply its change to that file in a disposable copy of the parent. For the upstream row use the patch supplied with the [SWE-bench Verified dataset](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified) for `pydata__xarray-4687`. The two trajectory files store the submitted diff in `info.submission`.

| Submission | SHA-256 of UTF-8 submitted diff |
| --- | --- |
| [Claude Opus 4.6](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_claude-4-6-opus/trajs/pydata__xarray-4687/pydata__xarray-4687.traj.json) | `2e84272ededf0e31303c4d27cb9d2912a2317e776011682e39fd7a02f5955f3a` |
| [GPT-5.2 high](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_gpt-5-2-high/trajs/pydata__xarray-4687/pydata__xarray-4687.traj.json) | `77bf492a3bc3b77d712998d8ca0a61a9e188da76874c6a1222ea14a960a4bdd8` |

Run from this directory with the root of the prepared source checkout:

```sh
python observe.py "$XARRAY_SOURCE"
```

## Live writer comparison

We selected this issue before grading the archived patches. Across four xarray issues selected for long GPT and Claude trajectories, only one of 353 observed generation turns overflowed a multi-tool batch at the default 24,000-character adviser limit. The landed and lexical projections both retained all 20 first-opportunity edit-line strings.

DeepSeek V4 Pro received the reported problem alone, with the production source excerpt, or with the lexical excerpt. Both source arms received up to 3,200 extra characters from the selected GPT tool batch. All three requests had the same 360-token output ceiling. Both assisted replies hit the cap. The direct response completed but referenced an undefined helper when executed on the parent. None produced a passing repair. The three calls cost $0.006981 by the benchmark tariff. This comparison cannot establish how the assisted arms would perform with more output tokens.
