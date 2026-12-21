# Does one executable example justify switching a frontier data-analysis answer?

[Checked repair comparison](checked-repair.md) tests whether providing a failed draft and one public input/output pair improves on a blind model retry.

[Matched local large-model retries](matched-draws.md) compares two independent samples each from Qwen3-Coder-Next and Llama 3.3 70B on 64 distinct problem origins, with token and call-time receipts.

Use the original [DS-1000 release](https://github.com/xlang-ai/DS-1000/tree/cddd24520f374c6cdf3497adf058467394f3cf0b/data). Both stored systems are OpenAI versions, GPT-4o 2024-08-06 and GPT-4 Turbo 2024-04-09. This tests escalation between model versions on data-frame programming. It uses actual historical submissions and exact upstream test code.

## Registered comparison

Before executing any candidate, freeze all 40 Pandas problems whose prompt contains “groupby”, “group by”, or “group-by” (case-insensitive) and whose metadata declare at least two test cases. They derive from 17 original problems, including several related perturbations. All 40 have answers from both models. The published runner uses every registered case. Use its first indexed case as an available acceptance check and reserve the other 44 individual cases exclusively for scoring. In a separate full execution run the unmodified upstream grader, including any test_string checks, and require its verdict to equal the conjunction of all isolated case outcomes. Require the reference code to pass every public, held and full evaluation; indicate missing coverage if any reference or harness check fails.

Start from GPT-4o. Request Turbo only when 4o fails the first indexed case. Deliver Turbo only when it passes that case. Compare both direct systems, the same rule with Turbo as anchor and 4o as its alternate, and the outcome-oracle ceiling of the actual pair. Score delivered answers on all held cases for their task, including any original form constraints. Separately report full published grades, paired wins/losses per task and per original problem (average within original), extra reads, switches and publicly passing answers that fail held checks. No repeated draws are present for these historical variants. No per-request prices or tokens are inferred.

The simulated caller has access to one labeled upstream acceptance case. The original submissions were already recorded. A production caller would need an equivalent executable check with an independently known expected result.

The isolated evaluator uses a previously cached digest-pinned Linux/arm64 image with Python 3.10, pandas 1.5.3 and NumPy 1.26.4 to match the named upstream environment for these tasks. The cache uses a separate Linux interpreter and wheels so that the host installation is untouched. Run candidates without network or writable host mounts. Store only IDs and verdicts in the report.

## Results

| Policy | Tasks passing every held case / 40 | Held cases / 44 | Full upstream solves / 40 | Model reads | Switches |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-4o | 22 | 26 | 20 | 40 | 0 |
| GPT-4 Turbo | 17 | 21 | 14 | 40 | 0 |
| 4o → Turbo on a failed example | **27** | **31** | **25** | 59 | 6 |
| Turbo → 4o on a failed example | 22 | 26 | 22 | 62 | 9 |

The 4o-first cascade rescued problems 186, 212, 219, 230 and 257. Each came from a different original problem and no delivered task regressed on held tests. One additional switch still failed its held case. Overall, two publicly passing selections failed on held inputs. The five improvements give +12.5 percentage points per task and +18.63 points when weighting the 17 original problems equally. The route reached the exact held-task ceiling for this pair. The reverse direction missed five available held-task solves. These archives contain one answer per model, so an equal-call repeated-4o comparison is unavailable.

All 40 references passed the unmodified grader and its individual extracted cases. Full-grader and isolated-case conjunction agreed for every model/task. The archive metadata on problem 135 record one test case; the pinned dataset provides two. Both answers have the expected problem and origin IDs. Excluding that row, fixed 4o scored 21/39 and the 4o-first route scored 26/39. The data contain related perturbations and only one or two held cases per task. Passing them does not certify correctness on arbitrary data frames.

## Reproduce

Use a Linux/arm64-capable Docker engine with the digest in `replay.py`, Node.js, Python and uv. Set `cache` to a local directory. These commands prepare the Python environment there and fetch the small hash-pinned release files. The evaluation runs offline inside the container and reuses previously downloaded sources.

```sh
uv python install --no-bin --install-dir "$cache/runtime" cpython-3.10.22-linux-aarch64-gnu
uv pip install --target "$cache/packages" --python-version 3.10 --python-platform aarch64-manylinux2014 --only-binary ':all:' --link-mode copy 'numpy==1.26.4' 'pandas==1.5.3' 'scipy==1.12.0' 'python-dateutil==2.9.0.post0' 'pytz==2024.2' 'six==1.16.0'
python3 -B replay.py "$cache" --fetch | diff - results.json
python3 -B -m unittest -q test_pandas.py
```


During transfer validation an explicit missing-module check found that the historical 4o submission on problem 121 imports SciPy. Regrading with upstream SciPy 1.12.0 installed reproduced every original verdict, including that submission's failures. The evaluator now distinguishes missing imports from candidate failures.
