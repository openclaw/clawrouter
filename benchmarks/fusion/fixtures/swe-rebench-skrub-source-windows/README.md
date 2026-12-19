# Where to look after finding the error message

A previous GPT-6.3 Astra patch fixed a Skrub datetime pipeline inside TableVectorizer. Calling the same scikit-learn pipeline directly on a one-column pandas DataFrame still failed. We asked Astra to make that input behave like its Series equivalent on training and held-out dates, preserve Series behavior, and reject a two-column DataFrame. We ran the direct pipeline six ways to obtain the actual observations given to the writer. This extends the original issue's reported usage. [Prior study](../swe-rebench-skrub-pipeline/README.md) · [Skrub issue](https://github.com/skrub-data/skrub/issues/1831)

Both arms had the same starting patch, public task, measured error, editable module, 58 source lines, low reasoning effort, and 1,300 output tokens. The text-match arm saw lines 1–58 around the message. The caller arm saw the message, the method raising the exception and the callers that discarded the method’s return value. The model could replace only lines included in its request. Locating the code therefore changed both the supplied text and the available edit positions. The writer received 1,253 input tokens in the text-match arm and 1,316 in the caller arm.

| Source for the writer | New patches | Direct pipeline checks | Original pipeline grid | Released fix targets | Released preservation |
| --- | ---: | --- | --- | --- | --- |
| Text match, three draws | 0 | 4/6 each | 24/24 each | 2/6 each | 125/125 each |
| Raising method and callers, first draw | 1 | 4/6 | 24/24 | 2/6 | 125/125 |
| Raising method and callers, second and third draws | 2 | 6/6 each | 24/24 each | 6/6 each | 125/125 each |

The first caller patch used a label-based accessor with integer `0` on a column named `birthday`. The public probe exposed the resulting `KeyError`. The second and third patches extracted the column by position and passed the returned Series to the wrapped estimator. Both passed all 131 released labels. Six calls cost $0.103176 at catalog tariffs, including the three completed responses proposing no edits. The arm order alternated across three pairs and all calls finished before candidate grading.

The experimenter had already examined this issue’s published repair and tests, and the preceding study had established that the retrieved source contained a complementary repair. Model requests contained the new public requirement, the executed results, and original source excerpts. These six draws measure repeated performance on one previously studied issue. The original eight-issue cohort score and cross-provider comparison are reported separately. [Frozen cohort](../swe-rebench-frontier-escalation/cohort.json)

## Replay

Run `python3 -B replay.py` in this directory for the six charged draws, or `python3 -B -m unittest discover` for fixture checks. Both use the standard library. To reproduce the direct and pipeline observations, start with the upstream checkout at the `base_commit` in [study.json](study.json). Apply the complete program patch emitted by the CLI.

```sh
python3 -B replay.py --patch draw2-callers > candidate.patch
git -C "$SKRUB_CHECKOUT" apply "$PWD/candidate.patch"
python3 -B replay.py --verify draw2-callers --checkout "$SKRUB_CHECKOUT"
```

The verifier checks the three source-module hashes, six direct pipeline observations and 24 original pipeline cases. The numeric expectations for Series and one-column frames are pinned to the starting patch’s observed Series values. Each candidate must reproduce them on both splits. Use a fresh checkout for each distinct program. `baseline` is the previously delivered patch retained by all three text-match draws. For the released score, use the pinned dataset’s test patch and parser from the [prior reproduction instructions](../swe-rebench-skrub-pipeline/README.md). The source excerpts in generated diffs inherit [Skrub’s BSD license](../swe-rebench-skrub-pipeline/skrub-LICENSE.txt).
