# Combining two frontier repairs for xarray polynomial evaluation

A reporter used a named vector whose data held absolute dates and whose dimension index held elapsed times. The working xarray release evaluated the polynomial at the elapsed times and returned the absolute dates as labels. GPT-5.2 high reproduced that behavior but changed dimension order for ordinary numeric broadcasting. Gemini 3 Pro high preserved ordinary broadcasting and fixed raw timedelta inputs, but missed the reported example. [Original issue and repair](https://github.com/pydata/xarray/pull/6599)

| Repair on the pinned parent | Reporter's numeric example | Upstream non-Dask polynomial cases | Calibration cases | Held-out input cases |
| --- | --- | ---: | ---: | ---: |
| GPT-5.2 high | Pass | 9/10 | 1/6 | 38/96 |
| Gemini 3 Pro high | Fail | 10/10 | 5/6 | 94/96 |
| Composed patch | Pass | 10/10 | 6/6 | 96/96 |

The composed patch also reproduces the example's dimension order and coordinate dtype. The gain is two held-out inputs over Gemini and one upstream regression over GPT. These are different inputs to **one historical function**. We chose this issue after discovering that the donors failed different checks. The production router has no dependency on this fixture.

## How the choice was fitted

Six calibration cases record whether each donor returned the expected values, labels and dimension order. The default is Gemini. We enumerated conjunctions of input rank, name, value dtype family and index dtype family that could switch to GPT. Minimize calibration errors, then the number of conditions, then use lexical order. Always-GPT and always-Gemini are included. The fitted rule switches when a vector is named for its dimension, its values are dates and its explicit index contains durations. The search recovered a rule we had already written by hand as a control. We froze the fitted rule before measuring the 96 grid outcomes.

The 96-case grid crosses two ranks, two naming configurations, three data families, four index families and two coefficient shapes. The calibration and holdout use different data, labels and dimension names. Ordinary inputs use the original implementation as their reference. Raw timedeltas are measured in nanoseconds from zero. The mixed-time case follows the reporter's compatibility convention. That definition and the feature vocabulary were chosen for this problem. The [committed patch](compose.diff) implements the fitted branch in one callable. It makes no runtime model calls.

## Reproduce

Run `python fit.py` to fit on the [recorded behaviors](behavior.csv) and score the separate holdout. To remeasure the behaviors, start three copies of [the xarray base](https://github.com/pydata/xarray/tree/6bb2b855498b5c68d7cca8cceb710365d58e6048). In each candidate copy apply just the `xarray/core/computation.py` change from the indicated diff. Keep a fourth unmodified parent as the reference. Git accepts `git apply --include=xarray/core/computation.py <diff>`. We used Python 3.11, NumPy 1.24.4 and pandas 1.5.3.

| Candidate | SHA-256 of archived patch |
| --- | --- |
| [GPT-5.2 high](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_gpt-5-2-high/logs/pydata__xarray-6599/patch.diff) | `73be00f4db32c1f26cd5a2c0015c6490d8fbd0f5a16c458ddb4762c2b61c325b` |
| [Gemini 3 Pro high](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260226_mini-v2.0.0_gemini-3-pro-high/logs/pydata__xarray-6599/patch.diff) | `e08972f7656222309ba5152d411d74570f77ec80ca8bdcffbfb13db442f110e5` |

```sh
python replay.py "$PARENT" "$GPT_CHECKOUT" gpt
python replay.py "$PARENT" "$GEMINI_CHECKOUT" gemini
python replay.py "$PARENT" "$COMPOSED_CHECKOUT" composed
```

Omit the last argument to measure a new candidate. The replay checks the original computation module's digest and exercises `xr.polyval` from the requested checkout. The ten upstream checks use the nine existing `test_polyval` examples plus the added timedelta example from the [Verified test patch](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified), all with Dask disabled. Each command prints the six calibration and 96 held-out outcomes, the numeric reporter example with order and labels checked separately, and the ten upstream outcomes. It uses the original test module in the parent checkout and the added timedelta fixture from the Verified test patch (SHA-256 `2a9adc7eb29d7432df899110022760f59276cb71ee66a0bc6781ec243c10416d`). See the [xarray license](xarray-LICENSE).

## Live synthesis control

DeepSeek V4 Pro received the same public task and original functions with no proposal, the GPT proposal, or both proposals. With one and two proposals it returned byte-identical functions that retained the broadcast regression. The direct attempt missed the public example. A second trial gave that shared draft two observed numeric regressions. The self-revision retained the broadcast regression; the peer-assisted revision missed the original example and passed 6/10 upstream cases when installed on the pinned parent. These five calls cost $0.014217 by the benchmark tariff. The 96/96 result belongs to the measured conditional composition.

A prospective [Astropy transfer benchmark](../swe-verified-astropy-stack/README.md) compares a first answer, a same-model second attempt and cross-model alternatives on a different repository.
