# Can a frontier model write the test that separates two fixes?

GPT-6.3 Astra wrote one additional test for each of two pairs of archived Python patches. Each pair had passed its original issue reproduction and preservation checks. The SQLGlot test distinguished five successful repairs from five unsuccessful ones. The NiceGUI test returned false on the parent and passed every patch. It catches several kinds of error, so its receipt cannot identify the cause of that false result.

| Targeted author pair | Original smoke | New test on parent | Opus 5 draws passing | GPT-5.6 Sol draws passing | Official solves, Opus / Sol |
| --- | --- | --- | ---: | ---: | ---: |
| SQLGlot 7457, Opus 0 + Sol 1 | Both pass | Fails | 5/5 | 0/5 | 5/5, 0/5 |
| NiceGUI 5914, Opus 0 + Opus 1 | Both pass | Fails | 5/5 | 5/5 | 3/5, 0/5 |

The original SQLGlot reproduction used a named table. The new test parses and regenerates the parenthesized query alternative from the public syntax, then checks that the regenerated query's syntax tree matches the original. Exact rendering is part of this particular test. The NiceGUI test exercises synchronous page creation during a simulated user's nested refresh. Both tests exercise real library behavior. [BigQuery AI.FORECAST syntax](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/bigqueryml-syntax-ai-forecast)

The coordinator chose both issues after seeing their grades. Four original worker prompts were verified against the two public issue descriptions. The test author received the worker-visible issue, anonymous candidate diffs in hash order, the existing reproduction and the public test API. It received no grades, reference patch, official test, model identity, or previous worker transcript. Each issue had one fresh request with the same 4,096-token output limit. Both responses were used verbatim after inspection, with imports and runtime setup supplied separately. The two requests together cost $0.163408 at catalog tariffs. The account recorded $0.002 under its fixed policy. Archived worker generation costs are unavailable.

We ran each test twice in separate network-isolated Python processes on its parent and ten candidate snapshots. All 44 outcomes were stable. We admitted a test only if its parent failed and exactly one patch in the original author pair passed. We retained the primary unless it failed the new test twice, the peer passed twice, and both patches passed their original reproduction and preservation checks. Selections were recorded before joining patch digests to official grades.

With Opus as primary, no selection changed. On SQLGlot, with Sol as primary and the next Opus draw as peer, five selections changed and all five were rescues. NiceGUI produced no switches, including the original author pair where the second Opus could have rescued a failure. These rotations reuse two known issues. They measure consistency across patches and provide no independent estimate of a cross-repository gain.

## Reproduce

Run `python3 replay.py` here to emit the decisions using only the observations and frozen probe bodies. Run `python3 replay.py --score` for per-issue, per-direction counts. The scorer verifies each candidate digest against the [original execution fixture](../README.md). The `first` and `second` columns hold results from separate processes. An uncaught exception, process timeout, malformed result or disagreement makes an observation invalid. The NiceGUI function catches its own timeout, assertion and runtime errors and records them as false.

For fresh observations, use the original fixture's source pins and matching Python dependencies. Apply only the candidate's changes to the runtime package in a clean copy of its parent. In an isolated interpreter place that copy first on `sys.path`, confirm the corresponding package's `__file__` is inside it, then run `asyncio.run(probe())` from the experiment module. NiceGUI uses an in-process ASGI client. SQLGlot parses and generates SQL locally. Repeat in a new process for each observation.

The patch digests and archived grades derive from the Nebius SWE-rebench Spring release under CC BY 4.0. [Pinned trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Dataset license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)
