# When a second failure changes a frontier repair

The reported Skrub datetime pipeline failed because its first estimator expected a Series and received a DataFrame. GPT-6.3 Astra repaired that input mismatch. Executing its edit uncovered a second failure: the pipeline returned a NumPy array where the caller required a pandas DataFrame. A neutral second look still returned the array. An Astra revision given the executed error and independently computed expected output repaired the public pipeline. [Upstream fix](https://github.com/skrub-data/skrub/pull/1899) · [Frozen cohort](../swe-rebench-frontier-escalation/cohort.json)

| Pinned program | Fit and held-out transform / 24 | Released fix targets / 6 | Released preservation / 125 |
| --- | ---: | ---: | ---: |
| Parent | 14 | 0 | 125 |
| Direct Astra | 14 | 0 | 125 |
| Neutral Astra revision | 14 | 0 | 125 |
| Astra revision with executed evidence | 24 | 2 | 125 |
| Upstream reference | 24 | 6 | 125 |

The two recovered release targets exercise the public `TableVectorizer` pipeline on ordinary and nullable pandas dtypes. The analogous Polars node also passed only on the evidence revision and reference. That Polars node is outside the 131 released labels and is reported separately. The four remaining release targets exercise the standalone single-column transformer's wrapped methods with one-column DataFrames. The upstream fix changed that base class. The writer's manually localized production spans covered `_apply_to_cols.py` and `_utils.py`, excluding the base class. This limits comparisons with the upstream fix.

## What changed the answer

The same-model and cross-provider control authors saw the same public request, source windows, first patch and fixed numeric control. Astra chose a bare datetime encoder with reversed row order. Its expected column names, index and per-column values were correct on the parent and first patch. DeepSeek V4 Pro returned valid JSON but proposed the original broken datetime pipeline as an unaffected control. Executing it on the parent disqualified it from preservation scoring. Its input is recorded for every program and excluded from the 24-scenario denominator. Neither control author found a regression in the direct repair.

The frozen grid already exposed the new error. The neutral and evidence writers received the same public issue, original source, first patch, edit format and 1,600-token limit at low effort. Both submitted against the original parent. The evidence arm additionally saw the actual array error, the input, and expected pandas outputs from independently applying the named transforms to each column. It kept the first pipeline step's input shape and configured child estimators that could provide pandas output when the enclosing pipeline's `set_output` failed. All edits and the route choice were frozen before opening release tests or the reference.

The direct call cost $0.049344, the neutral revision $0.059224 and the evidence revision $0.073884. Direct plus executed feedback cost $0.123228 in model tariffs. The two independent control authors added $0.055005. All five requests together cost $0.237457. Local execution and engineering time are outside those figures. This is one paired comparison on one localized issue, with ten related scenario improvements and two recovered test labels. The published scorer calls it a partial repair.

## Replay

Run `python3 -B replay.py` and `python3 -B -m unittest discover` in this directory. The fixture binds the concrete DataFrame column names, non-default indices and all numeric values at six decimal places, or the actual root exception. Identical matrices share one entry in `values.jsonl`. Two data families, six pipeline shapes and two public entry points produce 24 cases. Training has three rows and the held-out transformation has two different rows. Tests check that dropping the squashing scaler would change the expected values.

For a fresh check, use the upstream base in `run.json`, Python 3.12.16, pandas 2.2.3, scikit-learn 1.8.0, NumPy 2.2.4 and SciPy 1.15.2 with Skrub's runtime dependencies. For a writer program, apply the output of `python3 -B replay.py --patch grounded` to a pristine checkout. For the reference use the pinned release row's solution. Run `python -B replay.py --verify grounded --checkout /path/to/skrub` with the appropriate actor. It verifies the three source-module identities, both authored inputs and the complete frozen grid.

To reproduce the released result, apply that row's `test_patch`, run its `install_config.test_cmd`, and grade the pytest summary with the published parser. Each local run collected 203 nodes across the two modules; the release designates six target and 125 preservation labels. The CSV records the published label statuses and the additional Polars pipeline node. [Pinned benchmark](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39) · [Grading harness](https://github.com/nebius/SWE-bench-fork/tree/980d0cca8aa4e73f1d9f894e906370bef8c4de8a/swebench/harness)
