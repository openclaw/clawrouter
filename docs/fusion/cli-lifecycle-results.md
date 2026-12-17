# CLI lifecycle: scoped repair versus a joint model

The scoped workflow did not produce an accepted candidate. The strong joint control passed all 36 final checks in one call. There is no fusion gain in this trial.

| Arm | Calls | Observed estimate | Cache-neutral estimate | Public checks | Final checks |
| --- | ---: | ---: | ---: | --- | --- |
| Three Luna workers, two repair rounds, Sol fallback | 10 | $0.043830 | $0.043111 | 2/6 → 1/6 → 2/6; fallback rejected | Ungraded |
| Sol joint control | 1 | $0.011083 | $0.030596 | 6/6 | 36/36 |

The complete trial cost **$0.054913** observed and **$0.073707** cache neutral. These are client estimates from pinned catalog prices, not invoices. Local validation, fixture development and review are unpriced.

The [report](../../benchmarks/fusion/cli-lifecycle-report.json), [last admitted scoped candidate](../../benchmarks/fusion/candidates/cli-lifecycle-scoped-final.json), [strong candidate](../../benchmarks/fusion/candidates/cli-lifecycle-strong.json), and [public probes](../../benchmarks/fusion/probes/cli-lifecycle/) retain the result. Neither candidate changes production source.

## Frozen comparison

The task is [PR #319](https://github.com/openclaw/clawrouter/pull/319): make deployment CLI entry points import-safe, terminate after completed work even with open handles, and retain bounded cleanup and failing exit statuses. The source is `445e4fa54897e1def200430abe4a21c67cfa7e0c`; the reference is `a191852cd61979def27e2ac08bc9af67b10050de`.

Before inference, the trial froze three file owners, two repair rounds of up to three workers, one optional strong fallback, and an unconditional strong control. Both arms received the same public task and six lifecycle probes. Thirty original component tests were excluded from prompts and public feedback, then included in final grading. They were not inaccessible to the native runtime.

The baseline passed 2/6 public checks; the reference passed 6/6 public and 36/36 final checks. Preflight corrected an abort-insensitive fake fetch before inference. The outer runner timeout was increased from 240 to 320 seconds before inference to cover seven possible 40-second child deadlines; no source or test assertions changed in that adjustment.

## What failed

The cheap workers disagreed on the interface between the new CLI helper and its callers. Later repairs also had a missing import and nontermination. Workers saw their own latest response but the original peer files; they did not see the newly created peer helper. Peer visibility is a plausible intervention, not a complete explanation or a demonstrated fix.

The fallback returned eight edits plus one creation. Admission correctly rejected nine operations against an eight-operation cap, but the supplied schema had incorrectly allowed eight edits independently of the required creation. [#1923](https://github.com/openclaw/clawrouter/pull/1923) reserves creation slots in that schema. The rejected response stays rejected in this trial; it was not silently repaired or rescored.

The control ran after the fallback and benefited from its cached whole-task request. The cache-neutral comparison removes reported cache-read/write effects and still favors the control. Fixed order, one task and one sample per policy limit the conclusion. CLI-level train probes cover its no-op and error paths, not a completed production deployment.

The strong candidate passed a separate read-only source review with no P1/P2 findings. Shared autoreview was unavailable because the existing local Codex configuration failed before producing a validated report.

## Reproduce the retained candidates

In a disposable checkout at the source revision, materialize the selected JSON artifact's three `files` entries verbatim. Copy the two probe files into `test/` and create `.artifacts/`. Use Node 24.22.1 on Linux ARM64 with the source revision's dependencies; the trial reused a cached image and toolchain with networking disabled.

```sh
node --check scripts/deploy-cli.mjs
node --check scripts/observe-deploy-queue.mjs
node --check scripts/deploy-train.mjs
node --test test/lifecycle.test.mjs
node --test test/lifecycle.test.mjs test/deploy-train.test.mjs \
  test/deploy-queue-observation.test.mjs
```

The final command is the 36-check grading command for the strong artifact. The scoped artifact is retained to reproduce its public failure, not as a final-graded result. Native receipts bound candidate hashes to execution and confirmed all nine trial/qualification containers removed.
