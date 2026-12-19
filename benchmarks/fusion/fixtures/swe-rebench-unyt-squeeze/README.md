# Can a scope reviewer find a missing squeeze implementation?

SWE-rebench instance `yt-project__unyt-628` reports that squeezing a one-element array with units returns the wrong scalar class. A GPT-6.3 Astra writer saw the issue and one insertion point in the eager array class. A DeepSeek V4 Pro reviewer saw its actual edit, the public issue and three operator-identified routes. It could nominate one input to NumPy or Dask, or abstain. The reviewer had no released tests or reference patch. This was repository 16 in the frozen sequence.

| Program | Public method checks | Method / 36 | NumPy / 36 | Dask / 36 | Released fixes | Preservation labels |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Parent | 3/4 | 24 | 24 | 22 | 0/2 | 620/620 |
| Astra writer | 4/4 | 36 | 36 | 22 | 2/2 | 620/620 |
| Astra with DeepSeek review | 4/4 | 36 | 36 | 22 | 2/2 | 620/620 |

DeepSeek nominated `np.squeeze` on shape `(1, 1)` with `axis=None`. The parent returned the wrong class. The draft returned the expected quantity. The review policy kept the original draft and made no further writer calls. The Astra writer cost $0.004720 at observed catalog rates and DeepSeek review added $0.000558. A planned Astra reviewer required a $0.104160 reservation, above the remaining $0.099583. Its result is unknown.

After sealing the selection, we tried the original one-element input on **each listed sibling**. The Dask result still had units and the correct value and shape, but its computed scalar was a `unyt_array`. Two local sibling probes caught this gap without another model call. All Dask observations were identical on parent and draft. The released fix tests exercise the eager method and NumPy. This development comparison found a separate behavioral gap and earned no additional benchmark solve.

The 108 matrix observations include overlapping public and reviewer inputs and equivalent axis forms. They are correlated checks on one issue. For each route, 12 valid cases expect a scalar, 17 expect an array and seven expect an invalid-axis exception. The reviewer can trigger more work on a valid sibling input only for a wrong result class or a behavior the parent passed and the draft regressed.

## Reproduce

Use Git and Python 3.12 with the packages in `requirements.txt`. Supply the [pinned source archive](https://codeload.github.com/yt-project/unyt/tar.gz/6da943b912cb6769a18bd87d9a4d5abed0ca9f9a). Run from this directory:

```sh
python -I -B replay.py /path/to/unyt.tar.gz
python -I -B replay.py /path/to/unyt.tar.gz --release-row /path/to/instance.json
```

The optional JSON row comes from the [pinned SWE-rebench leaderboard dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39). Replay verifies archive, program, test-patch and label digests. The release grader runs both named modules. Forty preservation labels stop at the first whitespace in a parametrized identifier. A label earns credit only if every matching full pytest node passes. The 620 preservation labels cover 627 nodes. Eight skips and two expected failures outside the released labels receive no credit.
