# When a working JSON viewer fails the released adapter test

GPT-6.3 Astra repaired the user-visible Taipy JSON viewer on the seventh frozen repository. A nested array now showed its keys and values, JSON null had a visible representation, and clicks on all six JSON roots stayed read-only. The writer changed only the React component. The released Python test checks for a new fifth tuple field marking a JSON node. Astra's patch kept the original four-field tuple and failed that test. [Upstream issue and repair](https://github.com/Avaiga/taipy/pull/2797) · [Fixed cohort](../swe-rebench-frontier-escalation/cohort.json)

| Program | Correct display / 11 | Correct lock outcome / 11 | Both / 11 | Released target / 1 | Preservation / 84 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parent | 9 | 7 | 6 | 0 | 84 |
| Direct Astra | 11 | 11 | 11 | 0 | 84 |
| Released reference | 11 | 8 | 8 | 1 | 84 |

The lock-outcome column includes cases with no clickable value field. The table and unavailable-data controls had no field on any program. The parent also lacked a field for JSON null. On dispatched clicks alone the expected lock behavior occurred 4/8 times on the parent, 9/9 on Astra and 6/9 on the reference.

The reported issue says JSON editing is unsupported. We interpreted that as a click on a displayed JSON value sending no request for an edit lock. The reference still requests a lock on the JSON boolean, number and string. We did not attempt a persistent write. The direct patch uses the existing outer data-node storage type to identify JSON, whereas the released solution adds an explicit marker to the inner payload.

## What the verifiers contributed

The writer saw the public issue, human-localized production spans and an observed reproduction and ordinary control. Two independent calls saw the same issue, source, patch and fixed control. We asked for a new unaffected input, its expected display, whether clicking should request an edit lock, and a source-grounded justification. The fixed control used an ordinary number. Astra added ordinary boolean `false`. Both the parent and candidate showed the correct boolean and requested an edit lock. The new value covered the same interaction as the frozen ordinary `true` control. DeepSeek V4 Pro returned a Markdown-fenced answer to a plain-JSON request. The predeclared strict parser rejected it. The cross-family control remains unavailable.

All 11 frozen cases and the valid authored control passed on the writer. The route accepted the first patch before any released labels or solution were opened. No revision request was triggered. Three requests cost $0.159846 in total at observed tariffs, $0.079264 for the writer and $0.080582 for the two control authors. This issue produced no incremental model-assisted repair. Neither reporter validation nor a coverage percentage was established.

## Checking the interface independently

After grading, we crossed the two viewers with the old and new Python adapters on the same 11 cases. Astra's viewer passed all 11 with either payload. The reference viewer with the original adapter passed 5/11, including 8/11 display checks. The original object example displayed as `[object Object]` under this mismatched pairing. These two exploratory combinations were never submitted to the released scorer. The reference is public benchmark material. It was unavailable to the models.

## Replay

Run `python3 -B replay.py` and `python3 -B -m unittest discover` here. The frozen file contains 58 observations, including payloads, visible panel text, checkbox state, JSON viewer input and any edit-lock request. `released.csv` contains all 85 registered pytest outcomes on the three program versions evaluated by the released suite. A single private adapter assertion determines the one fix target. The suite has no frontend test.

To rerun the component check, use a disposable checkout at the Taipy base in `run.json` and a Python environment with its pinned-source dependencies. We used Python 3.12.16, Node 26.13.0 and the upstream frontend lockfile. Install the UI dependencies in a private directory using copies of `frontend/taipy/package.json` and `package-lock.json` with `npm ci --ignore-scripts --no-audit`. Keep the source pristine for `parent`, apply `writer.patch` for `direct`, or apply the release row's solution for `reference`. Run `python -B replay.py --verify direct --checkout /path/to/taipy --frontend-runtime /path/to/frontend-deps`, choosing the appropriate program. The command verifies both module digests and compares every new payload and observation to the recording.

The Python probe constructs file-backed JSONDataNodes and invokes the pinned adapter method. Ordinary nodes have controlled reads. The TSX probe mounts the real viewer with React DOM, jsdom, MUI and the real JSON viewer, passes a constructed outer node envelope, and clicks the displayed field. It substitutes GUI dispatch, unrelated child panels and the table body. This exercises the component interaction locally without a browser layout engine or running Taipy server. To reproduce the Python grade, apply the release row's `test_patch` and run its `install_config.test_cmd` against each program. [Pinned release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)
