# Docstub callable grammar and verifier coverage

Two independently sampled GPT-6.3 Astra patches repaired the reported `Callable[[float, int], str]` bug. Both made the real Docstub CLI emit a stub that lets mypy reject a wrong-arity callback. Both missed the same upstream requirement, `Callback[...]`. Even a perfect selector over the submitted programs could not fully solve this issue. [Docstub change](https://github.com/scientific-python/docstub/pull/123).

| Program | Selection | Hidden Python forms | Hidden Docstub forms | Released fixes | Released preservation | Raw pytest passed / failed / xfailed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Parent | 6/14 | 2/12 | 0/4 | 0/6 | 141/141 | 317 / 6 / 1 |
| Astra direct, selected | 14/14 | 12/12 | 4/4 | 5/6 | 141/141 | 322 / 1 / 1 |
| Fresh Astra | 14/14 | 12/12 | 4/4 | 5/6 | 141/141 | 322 / 1 / 1 |
| DeepSeek V4 Pro, parent fallback | 6/14 | 2/12 | 0/4 | 0/6 | 141/141 | 317 / 6 / 1 |
| Upstream reference, evaluated after selection | 13/14 | 12/12 | 4/4 | 6/6 | 141/141 | 323 / 0 / 1 |

## What the comparison measured

This is case 12 in the frozen repository cohort, `scientific-python__docstub-123`. The two Astra writers received identical wire requests and independently produced distinct patches. The DeepSeek writer proposed an edit outside the supplied range. Its runnable artifact is explicitly the unchanged parent. Writers had 600 output tokens and critics had 280. Astra used low reasoning effort, DeepSeek used none. This run tested these configurations on one issue.

We held back the released patch, tests and labels until the candidate hashes and selection were sealed. Four public examples, three fixed boundaries and four expressions from CPython 3.12.16's `tomllib`, `typing` and `wsgiref` modules were available for selection. Critics could propose up to four bounded expressions. Mypy classified the Python spelling. The parent transformer supplied per-symbol import resolution. We compared the parsed annotation AST and its imports. For the separate four Docstub inputs we froze Python equivalents. The downstream check runs the CLI on a package and type-checks two clients against the generated stub. The parent wrote an `Incomplete` annotation, exited 1 and let both clients type-check.

The Astra critic returned HTTP 400 on the messages field. Its request selected JSON-object output without mentioning JSON. The separately scheduled DeepSeek critic received an explicit JSON instruction and proposed four admitted cases, one already public. None exposed a direct-draft failure. The registered neutral and witness-guided revision arms therefore did not run. The earliest eligible patch that reproduced the public bug and maximized passes won. The critic comparison is incomplete. The four usable calls totaled **$0.029879** in estimated provider tariffs. The failed call's **$0.219040** reservation is unresolved. The separate gateway policy meter recorded $0.004. The public receipts omit raw model conversations and request identifiers.

## What escaped the verifier

A positive critic proposal had to contain a symbol named `Callable`. A negative needed a nested list AST, mypy rejection and rejection by the parent. The released `Callback[...]` case meets neither condition. Conversely, mypy rejects `Callable[[int, ...], str]`, which the upstream grammar accepts. The reference therefore scores below the two drafts on our selection criteria. An extra vote on the same criteria would still favor the incomplete drafts.

After opening the release we crossed four head names with three subscription shapes. The parent accepted 0/12, both drafts accepted the same 8/12, and upstream accepted 12/12. Each missed shape was a single ellipsis between brackets. This measures parser acceptance across names, including aliases. These twelve retrospective observations are kept outside selection and the held-out scores.

The published pytest scorer takes the first whitespace-delimited token of each test identifier, collapsing several parametrized cases. The 147 released selectors and the 324 executed pytest cases are two different denominators. No collapsed selector contained a mixture of pass and fail in this run. The expected failure was present in all programs.

## Reproduce

Run the following in this directory for the saved-observation replay. It needs only the Python standard library.

```sh
python3 -B -m unittest -v test_replay
python3 -B replay.py
```

To execute the parsers, type-checkers, CLI and native pytest suite, supply the [pinned source archive](https://codeload.github.com/scientific-python/docstub/tar.gz/aa075d9d0cf208ae6658a4c16955ac3c1436f30f) and use a disposable, network-disabled execution environment with Git. Install `requirements.txt` into a disposable CPython 3.12 environment before disabling the network. Qualification used CPython 3.12.16. The runner verifies the source digest, creates fresh checkouts in a temporary directory, and compares individual probe failures, CLI results, failed release selectors and complete raw counts against the receipts.

```sh
python -B qualify.py path/to/docstub-source.tar.gz
```

The fixture includes the released test patch and source patches, with Docstub's license in `docstub-LICENSE.txt`. [SWE-rebench leaderboard dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard).
