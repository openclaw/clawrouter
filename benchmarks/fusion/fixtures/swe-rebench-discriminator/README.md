# Can a frontier revision fix a caller that both model families missed?

On one OpenAPI code-generation issue, a Claude Opus 5 patch passed 12/15 unambiguous caller cases. The first GPT-6.3 Astra revisions tied it. All four second revisions reached 14/15, including all five unambiguous withheld variants. An extra critic produced no measured advantage over giving the writer the same execution evidence. Every candidate still failed to generate code for a partially mapped inheritance hierarchy. [Upstream issue](https://github.com/koxudaxi/datamodel-code-generator/issues/3070)

## What ran

The starting cohort contains five Claude Opus 5 high and five GPT-5.6 Sol medium trajectories for the same issue. All ten returned a patch, failed the official evaluation and rejected integer payloads at a named discriminator without an enum. This issue was selected after seeing aggregate failures. The seven withheld inputs vary values or declaration order within this issue. They measure transfer to related callers on a single task.

Each caller invokes the real generator, imports the generated Pydantic models and exercises both branches. The frozen dispatch check requires the mapped branch, exact JSON value and type, and rejection of the opposite primitive. A post-grade schema audit found that five of the 20 cases, including the first-stage witness and two withheld variants, accept each intended payload under both branches. The payload therefore fails JSON Schema `oneOf`. The raw dispatch count preserves what the original gate observed. The **unambiguous** columns score only inputs independently validated against exactly one branch. The 20 cases also include two exploratory cases, boolean and fractional tags.

The separate post-grade matched audit uses identical mapping keys in each integer/string pair, with distinct required fields per branch. The schema validator confirmed all 16 intended payloads and rejected all 16 wrong-primitive payloads. The first revisions transferred to three of those four pairs, up from one at O0. The second revisions passed all four.

| Candidate | Unambiguous /15 | Unambiguous withheld /5 | Raw dispatch /20 | Matched pairs /4 | Upstream targets /4 | Preservation /309 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Parent | 3 | 1 | 3 | 0 | 0 | 309 |
| Upstream reference | 10 | 3 | 10 | 1 | 4 | 309 |
| Starting Claude patch (O0) | 12 | 4 | 13 | 1 | 3 | 309 |
| Starting comparison GPT patch (S1) | 12 | 4 | 12 | 1 | 3 | 309 |
| Astra revision, either unaided draw | 12 | 4 | 17 | 3 | 3 | 308 |
| Astra with execution evidence alone, or either critic | 12 | 4 | 17 | 3 | 3 | 309 |
| Second revision, limited source | 14 | 5 | 19 | 4 | 3 | 308 |
| Second revision, expanded source, either draw or DeepSeek critic | 14 | 5 | 19 | 4 | 3 | 307 |
| Twelve new clean three-way combinations | 14 | 5 | 19 | 4 | 3 | 307–308 |

**First revision.** Each writer started from O0. Two independent Astra requests received the same issue and source excerpts. Three more received the observed dispatch mismatch. Of these, one got only the execution evidence, one also got an Astra critique, and one got a DeepSeek V4 Pro critique. Candidate hashes and the public acceptance rule were sealed before fresh grading. Every revision passed the gate. All four additional raw dispatch passes came from overlapping schemas. Both unaided draws regressed a preservation test. The three evidence arms kept all 309 preservation tests. Each still missed an integer enum wrapped in an inline `allOf`.

**Second revision.** After the first grades were known, four writers received the first unaided repair and the newly observed inline failure. A limited-source writer saw the existing excerpts. Two expanded-source draws also saw and could edit the JSON Schema parser. Another expanded writer received a DeepSeek critique. All four passed the inline caller and failed only the exploratory fractional caller. Expanded visibility and edit permission varied together. The registered test names, expected snapshots and reference implementation were excluded from both stages' model inputs.

**Patch composition.** After grading, we applied each second revision to each first revision with plain three-way text merge using the first unaided repair as the common ancestor. Four of 20 pairs conflicted and kept the first revision. Four reproduced the original second revisions and twelve produced new source. Nine of the twelve preserved 308 upstream checks and three preserved 307. None combined the seven withheld passes with all 309 preservation checks.

The first stage used seven calls at a catalog tariff of $1.007937. The second used five at $0.823289. The gateway recorded $0.012 across these twelve requests under its billing policy. Archived candidate generation is excluded. The per-call model, charge, tokens and observed latency are in [study.json](study.json). Cache reuse and network latency can affect these single-request comparisons.

**What every candidate missed.** The registered partial-mapping case uses a base object, one explicitly mapped subtype and an implicit sibling. The parent, all ten archived drafts, all nine new revisions and all twelve new clean compositions exited with generator error 2. The upstream reference generated the module successfully. Our 20 caller cases and eight paired schemas all supplied a complete mapping. This failure occurs before snapshot comparison.

## Replay without inference

From this directory, run the following with Python 3.10 or later. The replay joins caller results, matched pairs and individual registered failures for all 33 source variants. The choices-only path reads just the caller observations and applies each stage's public admission rule.

```sh
python3 -B -m unittest discover
python3 -B replay.py --choices
python3 -B replay.py
```

To reproduce a patch, set `CANDIDATE` to a disposable checkout at the parent revision in `study.json`. Run these commands from the fixture directory. The first line creates O0. Each following line advances that checkout to the next stage.

```sh
python3 -B revision.py O0 | git -C "$CANDIDATE" apply -
node request.mjs handoff evidence "$CANDIDATE" > /dev/null
python3 -B revision.py handoff/directA | git -C "$CANDIDATE" apply -
node request.mjs retrieval limited "$CANDIDATE" > /dev/null
python3 -B revision.py retrieval/limited | git -C "$CANDIDATE" apply -
```

`request.mjs` verifies the issue, source slices and exact serialized request bytes against recorded SHA-256 values and writes the body to stdout. It makes no network call. For a composition, prepare separate checkouts for a first revision, `handoff/directA`, and a second revision. Run `python3 -B compose.py FIRST DIRECT_A SECOND`. A clean result emits the two-file digest in `compositions.json` and a patch relative to FIRST. A conflict returns the paths and an empty patch.

For native execution we used CPython 3.13.18 and the packages in `requirements.txt`. Install the parent package with version metadata in an isolated environment, then run the observer there against a disposable candidate checkout. The study used version `0.0.0+g5dcbc09a9086` for the pinned source distribution. Grading loads candidate source from the checkout. Run generated code in a disposable environment without credentials or network access.

```sh
python -B observe.py "$CANDIDATE"
python -B observe.py --matched-types "$CANDIDATE"
python -B schema_audit.py | diff - schema-audit.json
```

For the registered grade, apply only the released instance's `test_patch` under `tests/` to the candidate, then run the pytest node IDs in `registered.json` from that checkout with its `src` first on the Python path. The parent passed 309/313 and the upstream reference passed 313/313 with this setup. The full replay includes every failed node ID.

The issue, archived starting patch and trajectory-derived records are adapted from Nebius SWE-rebench under CC BY 4.0. The fixture adds caller schemas, native observations, requests and incremental revisions. The original generator source carries its upstream MIT license. [Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Trajectory license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE) · [Upstream license](UPSTREAM-LICENSE)
