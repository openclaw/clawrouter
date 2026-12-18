# Can a test author distinguish two frontier repairs that pass the same checks?

A negative-flag study had already covered Click. We selected two fresh Spring SWE-rebench issues with runnable Python interfaces, Fromager's graph removal and CanvasAPI's feature names. Each had five archived Claude Opus 5 and five GPT-5.6 Sol patches with the same public issue. All 20 passed one issue-level check and one preservation check on their respective repositories. These tasks were selected from public issue descriptions. Earlier work had exposed aggregate Spring scores.

We asked GPT-6.3 Astra for up to four declarative inputs, their expected results, and the public contract behind each distinction. Four calls covered one mixed pair and one same-provider pair per issue. The author saw the original issue, two anonymous production diffs ordered by digest, and the outcomes of the tied checks. The tool executed admitted inputs on the actual packages. Ground truth and reference patches were opened after sealing choices. The author could abstain.

| Pair read by the author | Proposed cases | Different behavior observed | Primary / selected / either solved |
| --- | ---: | --- | --- |
| Fromager, Opus 0 and Sol 1 | 0 | No | 1 / 1 / 1 |
| Fromager, Opus 0 and Opus 1 | 0 | No | 1 / 1 / 1 |
| CanvasAPI, Opus 0 and Sol 1 | 4 | Yes | 1 / 1 / 1 |
| CanvasAPI, Opus 0 and Opus 1 | 0 | No | 1 / 1 / 1 |

A challenger needed a strict gain on positive cases and had to preserve existing behavior. Ties retained Opus. Its primary already solved both issues. Applying the frozen mixed checks to the remaining four rotations per issue separated three more CanvasAPI pairs. There were zero registered rescues or regressions. These additional draws reuse the same tasks and authored checks. The four new calls totaled $0.260056 at the gateway's catalog tariffs. Archived worker costs are unknown.

## What the test author found

Several CanvasAPI patches accepted a string in the helper but later read parent attributes from that string when constructing an update or delete request. Opus 0 sent PUT to the expected account feature path. Sol 1 raised AttributeError before issuing that request. All four authored cases came from this same failure.

After opening grades we exercised a separate end-to-end client sequence. We loaded a receiver through Canvas, retrieved a flag by name, set it to off, and deleted it. The real library constructed each HTTP request. An offline requests-mock adapter served fixture responses and recorded the prepared request methods, paths and form payloads. We checked the decoded return objects and repeated each run twice in all three scopes (account, course and user).

| CanvasAPI repairs | Registered utility tests | String lifecycle across three scopes | Feature-object control |
| --- | --- | --- | --- |
| Opus 0–4, Sol 2 | 62/62 each | 3/3 each | 3/3 each |
| Sol 0 and 1 | 61/62 each | 0/3 each | 3/3 each |
| Sol 3 and 4, upstream reference | 62/62 each | 0/3 each | 3/3 each |

Every Fromager candidate passed all 21 registered graph tests. Both clean parents preserved their registered controls and both reference patches passed their registered tests. All twenty local candidate solve flags matched the archived grades. If Sol is placed first retrospectively in the five CanvasAPI mixed pairs, the same check changes four selections, taking lifecycle success from 1/5 to 5/5 and registered success from 3/5 to 5/5. This order was evaluated after grading. It is a sensitivity analysis on one issue.

## Replay

From this directory:

```sh
python3 -B replay.py
python3 -B replay.py --choices
python3 -B -m unittest test_study
```

The selector uses only native observations, contracts and author cases. Grades are loaded after choosing. To run the public checks yourself, apply the relevant archived model patch to a separate trusted copy of the parent in study.json. Supply the declared project dependencies in that copy's Python environment. Fromager's graph observer uses packaging and requests. CanvasAPI uses arrow, pytz and requests, with requests-mock for the lifecycle. The fixture's observations were taken with CPython 3.13.

```sh
python3 -c 'import json; print(json.dumps(json.load(open("study.json"))["projects"]["canvasapi"]["inputs"]))' | python3 -B observe.py canvasapi "$PATCHED_CANVASAPI"
python3 -B lifecycle.py "$PATCHED_CANVASAPI"
```

To reconstruct an author request, put the verbatim problem_statement in issue.txt and the two full model_patch strings from the named trajectories in O0.diff and S1.diff (or O1.diff for the same-provider arm). The command verifies their hashes, reproduces the original production-only patch order and checks the canonical gateway request digest without sending it.

```sh
node request.mjs canvasapi mixed "$INPUT_DIRECTORY" > request.json
```

The issues and archived patches are from Nebius SWE-rebench, CC BY 4.0. Qualification records contain the registered test counts and distinct client traces. [Task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Archived trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026)
