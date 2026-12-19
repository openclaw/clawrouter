# Does a second model improve Astropy's nested separability calculation?

Astropy reports which inputs affect each output of a model. Putting two models in parallel with `&` should put their dependency matrices in separate diagonal blocks. In the reported bug, nesting two linear models to the right of a sky projection made each linear output appear to depend on both linear inputs. [Original issue](https://github.com/astropy/astropy/issues/12906)

We chose this issue and froze the protocol before opening its six archived candidate patches. The previous aggregate SWE-bench studies included the issue. The unit of transfer is one scientific Python issue. [Earlier xarray composition](../swe-verified-xarray-polyval/README.md)

## Decision rule

The primary must fix the exact right-nested example, preserve two parallel linear models, and preserve the equivalent left-nested expression. If it fails, try the next intact candidate in order. If none passes, try a clean three-way merge of the primary with each alternate in order, applying the same gates. If none qualifies, keep the primary. Only production edits enter the comparison. The three pools were Opus → GPT → Gemini, Devstral run 0 → Devstral run 1, and Devstral run 0 → DeepSWE. The Devstral comparison uses independent attempts with the same published harness and temperature.

The held-out oracle builds the expected matrix directly from four leaf matrices and rectangular block diagonals. It covers every ordered binary tree of one through four leaves over a linear model, sky projection, axis swap and duplicated input. Removing the three gate expressions leaves 4, 15, 126 and 1,280 cases by leaf count. They include repeated subtrees and equivalent expected matrices. The upstream suite also exercises other composition operators.

## Results

| Candidate | Gate examples / 3 | Held-out trees / 1,425 | Original tests / 11 | Verified tests / 15 |
| --- | ---: | ---: | ---: | ---: |
| Unmodified parent | 2 | 158 | 11 | 13 |
| Claude Opus 4.6 | 3 | 1,425 | 11 | 15 |
| GPT-5.2 high | 3 | 1,425 | 11 | 15 |
| Gemini 3 Pro high | 3 | 1,425 | 11 | 15 |
| Devstral 2 (123B), run 0 | 3 | 1,425 | 11 | 15 |
| Devstral 2 (123B), run 1 | 3 | 1,425 | 11 | 15 |
| DeepSWE-Preview, run 0 | 3 | 1,425 | 6 | 10 |

All three policies kept their primary. Each primary already passed every check, so another attempt had zero observed headroom here. Four submitted patches produced a byte-identical production module: Opus, Gemini and both Devstral attempts. GPT used a different slice with equivalent behavior on these inputs. All candidates were generated historically. This replay made no inference requests.

DeepSWE passed every held-out tree but introduced five failures in previously passing tests. Its repair returns a block diagonal at every compound node, even when the original operator composes models in series. Every generated tree used only parallel composition. Adding more parallel trees would leave that mistake undetected. The original and Verified columns overlap; all registered tests ran without skips. [Per-candidate outcomes, hashes and source URLs](results.csv)

## Replay

Use Python 3.11 with NumPy 1.24.4, SciPy 1.10.1 and pytest 7.4.4. The native replay used Astropy built from the Verified parent below. The scorer can compare trusted candidate files side by side in that environment without changing the installed package. [Parent source](https://github.com/astropy/astropy/tree/d16bfe05a744909de4b27f5875fe0d4ed41ce607)

For each candidate, start with that parent and apply the prediction with `git apply --include=astropy/modeling/separable.py candidate.diff`. For the Hugging Face predictions, take the UTF-8 bytes of `model_patch` from the JSONL row with `instance_id` equal to `astropy__astropy-12907`. The results file includes each source URL, the submitted patch digest and the applied module digest. The submitted Devstral run 1 test edits are outside the production patch.

```sh
python score.py gates --source path/to/astropy/modeling/separable.py
python score.py holdout --source path/to/astropy/modeling/separable.py
```

For the upstream comparison, run the parent test module once against each installed candidate. Then apply the dataset's `test_patch` for this issue and run the tests in `FAIL_TO_PASS` and `PASS_TO_PASS`. All 15 IDs are in the same module; running the patched module also executes those 15 tests. Use a clean copy of the tests for each candidate. [Verified dataset](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/tree/c104f840cc67f8b6eec6f759ebc8b2693d585d4a)

```sh
python -m pytest -q --noconftest astropy/modeling/tests/test_separable.py
```
