# Can a frontier worker's own tests tell us when to buy a peer?

On 110 Python issues, buying a GPT-5.6 Sol challenger whenever Claude Opus 5 lacked a visible passing test summary would have requested 78 challengers and missed the only patch that could rescue the primary. On the July multilingual cohort the same rule requested 102 of 111 and retained all 13 possible rescues. Keep this rule in the benchmark. It does not transfer well enough to enable for traffic.

## Matched attempts

We fixed Opus draw 0 as primary, Sol draw 1 as the cross-provider challenger and Opus draw 1 as a same-model control. The benchmark uses five canonical attempts per configuration in each publication. All 2,210 trajectories matched their source grades. After removing a trailing `_interface` suffix for overlap checks, all 110 Spring issues were absent from July. The 100 Spring issues from previously unseen repository owners give the same result for Sol's one available rescue. [Pinned data and license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/README.md)

The gate uses the last recognizable test invocation in the primary agent's tool calls. Returning the primary requires a successful shell tool result and a visible nonempty passing runner summary. Every recognized positive in the archive came through a head or tail pipeline (53 July and 139 Spring across five draws). The final filter can return success and hide a later failure. The source does not establish the underlying runner exit status. Commands that merely mention tests and assistant assertions cannot certify a pass. The recognizer covers a limited set of shell commands and output formats. A worker can test before its final edit, exercise only a narrow behavior or see truncated output.

| Cohort / peer | Primary | Peer | Peer requests | Available rescues retained | Random gate expectation at same count | Directly taking every requested peer | Best possible after gating |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| July / Sol | 70/111 | 68 | 102 | 13/13 | 11.95 | 71 | 83 |
| July / second Opus | 70/111 | 69 | 102 | 4/4 | 3.68 | 70 | 74 |
| Spring / Sol | 69/110 | 54 | 78 | 0/1 | 0.71 | 58 | 69 |
| Spring / second Opus | 69/110 | 70 | 78 | 3/5 | 3.55 | 69 | 72 |

Ten of the 32 Spring primaries with recognizable passing tests failed the independent benchmark. July had nine recognizable passes, all correct on draw 0. Across five cyclic draw pairings the Spring gate retained 8 of 12 possible Sol rescues (8.85 expected at random), and 21 of 27 second-Opus rescues (20.17 expected at random). The five rotations reuse each issue and do not constitute five independent replications.

## What a larger model actually selected

On July's previously studied 38-issue diagnostic scope, keeping the primary after a passing test would have saved three challenger generations and preserved the recorded 33/38. The two solos scored 30 and 29. As an additional retrospective control we evaluated Claude Fable 5 on those same issues under the common scaffold. Its prespecified draw 0 scored 30/38. Fusion alone solved five issues and Fable alone solved two. Across all five fixed Fable draws the scores were 30, 29, 32, 31 and 31. The earlier July investigation had already exposed aggregate Fable results.

For a new comparison, we fixed 14 ordinary Python repositories absent from July before opening Spring grades. There were 19 source issues, 17 with three nonempty patches within the 22,000-byte pair limit and 16 after scope and privacy screening. We sorted eligible issue IDs by SHA-256, took one per repository and stopped at eight. No disagreement filter was used. The repository pool was Delgan/loguru, Deltares/HYDROLIB-core, DestinE-Climate-DT/AQUA, GenericMappingTools/pygmt, PyCQA/isort, PyPSA/PyPSA, Ultraplot/UltraPlot, scikit-learn/scikit-learn, sqlfluff/sqlfluff, sunpy/sunpy, tobymao/sqlglot, unit8co/darts, zarr-developers/VirtualiZarr and zauberzeug/nicegui. We sealed the pairs before inference and the verdicts before opening grades. The judge saw the public issue and anonymous verbatim patches. We used GPT-6.3 Astra, fresh contexts, medium effort, a 1,536-token limit and the July prompt, which still referred to a UI issue. The first slot and which arm ran first alternated by issue. A first vote favoring the primary or abstaining settled the choice. A peer required agreement under opposite presentations.

| Fresh Spring arm | Primary | Peer | Astra selection | Best available | Actual judge calls | Judge tariff | Calls with gate (replay) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sol peer | 5/8 | 3/8 | 5/8 | 5/8 | 10 | $0.613120 | 8 |
| Second Opus | 5/8 | 6/8 | 5/8 | 6/8 | 10 | $0.798760 | 7 |

The judge retained the working primary on both mixed pairs where the choice mattered. It missed the working second Opus patch on the NiceGUI issue. With six peer requests per arm, the own-test gate would preserve both selected scores. The retained calls carried tariffs of $0.450872 and $0.503368 respectively. Actual consumption was 24 distinct archived candidate attempts and 20 fresh judge requests. Candidate prices and a standalone Astra coding-agent baseline are unavailable. Eight repositories give a prospective check with little power to estimate a small quality gain.

## Which issue did the judge see?

We subsequently matched the eight worker issue texts against the separate public task table. Six matched after trimming whitespace. On Loguru and PyGMT the published statement added an acceptance-criteria block. The frozen judge saw the archived worker issue on every comparison. On the Loguru parent, a hand-written check fixed from that issue alone required actionable missing-key reporting and preservation of ordinary logging. It failed on the parent and passed on every candidate, although all three had failed the official grade. The published criteria specifically require advice on binding extra values and cover exception behavior and configured record patchers. This establishes a discrepancy in the information used for this benchmark. [Public task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/README.md)

## Replay

Run `python3 -B evidence_replay.py` and `python3 -B -m unittest discover` here. The first command reports each rotation, the held-out-owner subset, the frozen July selection and both Spring arms. It verifies the public vote sequence and joins candidate patch fingerprints to archived grades. No provider is needed.

To reproduce the projections with Python 3.11+ and PyArrow, run `python3 collect_evidence.py JULY_DIR SPRING_DIR`. Add `--panel` for the Spring patch fingerprints or `--fable` for the July Fable control. Compare stdout to `runner-evidence.csv`, `spring-candidates.csv` or `fable-scope.csv` respectively. The full-file collector checks the upstream SHA-256 for each shard it consumes. The original Spring experiment read selected column ranges from pinned shard URLs, with byte lengths and Content-Range checks. It did not recompute whole-file hashes for partially cached shards. The fixtures contain scalar observations and hashes adapted from Nebius under CC BY 4.0. [July files](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/multilingual_2026_07) · [Spring files](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026)

[Can two frontier patches preserve what each got right?](pool-composition.md)
