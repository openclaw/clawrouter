# Lower reasoning cost did not produce a cheaper correct repair

On this fresh fixed-order Kurdish-locale task, medium-effort GPT-OSS passed;
low effort and its reviewed revision failed compilation. Standalone Luna passed
and cost less than either initial Groq call. This is evidence against promoting
the tested low-effort configuration, not a general ranking of reasoning modes.

[Machine report](../../benchmarks/fusion/dayjs-effort-report.json).
The task is [Day.js #1725](https://github.com/iamkun/dayjs/pull/1725), at
`5a108ff3159c53fd270ea7638f33c35c934d6457`. It adds the specified Kurdish AM/PM
strings, identical for `a` and `A`, with the usual noon boundary.

| Arm | Compiler | Original | Public | Official | Logical cost, USD |
| --- | --- | --- | --- | --- | ---: |
| Windowed GPT-OSS, medium | Pass | 42/42 | 15/15 | 43/43 | 0.000570 |
| Windowed GPT-OSS, low | Fail | Not run | Not run | Not graded | 0.000311 |
| Low + Luna critic + low revision | Fail | Not run | Not run | Not graded | 0.001207 |
| Standalone Luna, medium | Pass | 42/42 | 15/15 | 43/43 | 0.000237 |
| Standalone Sol, medium | Pass | 42/42 | 15/15 | 43/43 | 0.004099 |
| Public-gated fallback policy | Same Luna candidate | 42/42 | 15/15 | 43/43 | 0.001444 |

Six physical calls cost **$0.006113** on the frozen estimate basis. Logical arms
share calls, so do not add the table. Groq uses the conservative $0.17/M input
and $0.36/M output bound; estimates are not billing statements. Cache-neutral
estimates and token counts are retained in the report.

The paired Groq drafts received the same preselected numbered windows and public
fixture, with explicit medium versus low effort. Their output counts were 1,096
versus 398 tokens, including 1,016 versus 193 reasoning tokens. The low draft
rewrote part of the `formats` object incorrectly. The critic identified the
structural defect, but the admitted revision still failed compilation. Valid
edit JSON and an in-bounds range did not establish a valid program.

Luna and Sol received full original locale source and the same public fixture.
All three passing candidates add the requested field without changing existing
locale values. Independent source review found no P0–P2 issue within the task.
Selection used original/public checks and was sealed before official grading.
No invalid candidate was restored or accepted after a failed revision.

## Protocol and reproduction

This row was selected at position 11 of the existing frozen metadata ordering.
The medium/low comparison was declared before this task's model outputs, after
the preceding [windowed recovery diagnostic](windowed-repair-recovery.md).
It is a separate protocol stratum, not a retrospective change to that trial.
Every Groq request, including revisions, was capped at 8,192 wire bytes before
reservation. The initial [windows](../../benchmarks/fusion/dayjs-effort-windows.json)
were fixed before reference inspection. Revision prompts used full candidate
context within the same request cap.

Apply a published candidate patch to the exact source base. Reuse the
[dependency manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json)
and [lock](../../benchmarks/fusion/dayjs-ordinal-deps.package-lock.json), Node
24.22.1 on Linux arm64, `BABEL_ENV=test`, `TZ=UTC`, and Jest 22 in band without
cached transforms. Map `^dayjs$` to `<rootDir>/src/index.js` and use `babel-jest`.
Run `test/locale.test.js`, `test/display.test.js`, and the
[public fixture](../../benchmarks/fusion/dayjs-effort-public.test.js). Apply the
[official test patch](../../benchmarks/fusion/dayjs-effort-official-tests.patch)
only after selection. The [upstream MIT license](dayjs-LICENSE.txt) is retained.

One locale task cannot establish broad accuracy or cost savings. No production
default or model routing policy changed. The useful result is narrower: lowering
reasoning reduced tokens here, while the verifier correctly rejected both
incorrect programs; the cheaper passing Luna control remains the baseline to beat.
