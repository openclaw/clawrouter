# Does a passing synchronous check tell us which reactive repair to keep?

All ten archived frontier patches fixed the reported four-way fan-out in Param. A single input change went from four expensive calls to one, and all four subscribers received their own correct values. One Claude Opus 5 patch still failed an asynchronous upstream test. A frozen selector using the reported synchronous behavior kept that patch. [Public issue](https://github.com/holoviz/param/issues/1117)

## What the subscribers observed

The experiment used five Claude Opus 5 high and five GPT-5.6 Sol medium canonical attempts with matching issue prompts. Each patch ran on the same pinned parent. The public gate used one and four real Param watchers. It checked calls, arguments, notifications, final arithmetic and the absence of extra work on warm reads. All ten also passed three withheld scenarios covering repeated changes, reversed subscription order and independent parameter objects. These are library subscribers, with no Panel browser or rendered UI.

| Source | Calls after a change, four subscribers | Registered tests passed | Late async subscribers received the first result | Async work shared across both inputs |
| --- | ---: | ---: | --- | --- |
| Parent | 4 | 94/96 | No | No |
| Upstream reference | 1 | 96/96 | No | Yes |
| Opus run 3 | 1 | 95/96 | No | No |
| Other four Opus and all five Sol runs | 1 | 96/96 | Yes | Yes |

The last two columns describe a piped coroutine. We designed this experiment after grading identified the failed async test. Two consumers demand input 2 and two join while the producer is waiting on an explicit event. We release the producer and record four rounds of reads, allowing 40 event-loop yields between rounds. The reference finished the producer before the first read. All four values still read `Undefined` in every round. On the other nine patches they read `[12, 6, 4, 98]`. All twelve sources delivered the correct second result after the input changed to 7. The bounded observation window establishes exactly when we read the values.

A separate schedule changes the input while its predecessor is still blocked, then releases the new generation first. The observer also repeats both schedules using a bound reactive callable. All ten patches delivered the correct numerical values in these three scenarios. Opus run 3 duplicated work on the piped overlap case. The fixtures report sharing, producer completion and returned values separately.

## Selection and limits

Start at Opus run 0. Retain it if it passes the synchronous gate. Otherwise, take the next-index Sol patch if it passes, with an equivalent next-index Opus choice as the retry control. Repeat across five starting indices, wrapping at five, and report Sol-first separately. The rule was fixed before running candidates. Every primary passed it. Opus-first solved 4/5 registered runs, Sol-first 5/5. Using the late async case retrospectively selects Opus 4 or Sol 4 in place of Opus 3. Both alternatives reach 5/5; the initial run-0 comparison stays tied. These rotations represent one issue. Archived generation costs are unknown. No new inference was used.

## Reproduce

Run the frozen and retrospective decision replay from this directory. The replay uses only Python's standard library. Raw observations are grouped by byte-equivalent decoded results. Every candidate is assigned to exactly one group per observer.

```sh
python3 -B -m unittest discover
python3 -B replay.py
```

To run a native observer, prepare a disposable checkout of the pinned upstream parent. For a candidate, locate its `trajectory` in the pinned Spring shards, extract the UTF-8 `model_patch` column and verify its SHA-256 against `study.json`. Apply only its `param/**` production changes. The parent needs no patch. For the reference, use the released instance's production `patch`. [Pinned Param source](https://github.com/holoviz/param/tree/833c8f05f7a47fa1476620307ef7fd447c45e6fb) · [Spring trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026)

```sh
git -C "$CANDIDATE" apply --include='param/**' "$PATCH"
python3 -I -B observe.py "$CANDIDATE"
python3 -I -B overlap.py "$CANDIDATE"
```

The observers import Param from the supplied checkout. We used disposable environments without network access. For registered grading, apply only `tests/**` from the released `test_patch` and run the 96 pytest node IDs in `study.json` with the selected checkout on the Python path. We used CPython 3.13.18, pytest 9.0.2 and pytest-asyncio 1.3.0 in auto mode. The fixture includes the individual registered failure IDs.

The issue-derived observations, identifiers and patch hashes adapt Nebius SWE-rebench data licensed CC BY 4.0. [Task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Dataset license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)
