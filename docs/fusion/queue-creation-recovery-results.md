# Queue observation creation and recovery

The recovered cheap-model artifact passes 41 component checks and independent source review. It took 15 calls across its development lineage, costing **$0.029758** observed and **$0.028846** cache neutral. The retained strong control passes the same 41 checks from one original call: **$0.039956** observed and **$0.034722** cache neutral.

This is a working component result, not a demonstrated general fusion gain. The predeclared target of less than half the strong control cost was missed. All 33 exploratory calls, including failed branches and controls, cost **$0.173211**; fixture work and review are unpriced. The final checks were exposed during development, and the two final artifacts did not receive identical prompt histories.

| Final artifact | Paid calls | Observed estimate | Cache-neutral estimate | Checks |
| --- | ---: | ---: | ---: | ---: |
| Recovered Luna lineage | 15, including ancestors | $0.029758 | $0.028846 | 41/41 |
| Retained Sol control | 1; no paid retest | $0.039956 | $0.034722 | 41/41 |

The [machine-readable report](../../benchmarks/fusion/queue-creation-recovery-report.json), [recovered candidate](../../benchmarks/fusion/candidates/queue-creation-recovered.json), [strong candidate](../../benchmarks/fusion/candidates/queue-creation-strong.json), and [probe suite](../../benchmarks/fusion/probes/queue-creation/) preserve the reproduction inputs and cost distinctions. Neither artifact is applied to production source.

This development sequence tests whether bounded cheap-model repair can complete a three-file change with one new module. Public-test passes initially hid regressions. The extended suite and independent review exposed them before acceptance.

The task is [PR #318](https://github.com/openclaw/clawrouter/pull/318): accept the real Cloudflare tail identifier format, preserve deployment receipt IDs, and add a standalone read-only queue observer. The fixed source is `517d2d432afab80a841098b340b82075d2c3d6c2`; the reference is `445e4fa54897e1def200430abe4a21c67cfa7e0c`.

## What the sequence established

- Native creation can materialize a complete candidate, verify it, and clean up without changing the source snapshot.
- Omitting public test source from the prompt produced repeated diagnostic failures in both cheap and strong models. Providing the same public tests improved both.
- A public pass was insufficient: later checks caught a removed `recoverTrain` return value, incorrect polling, mislabeled connection failures, and a CLI that tried to read its output file before creating it.
- Saved operations let corrections preserve accepted sibling files and avoid paying for new drafts. The runner separately attributes prior and new inference costs.

## Scope

All final checks are public development regressions. Earlier holdouts were promoted after their failures were observed. There is no fresh holdout or generalized routing claim. The initial task was selected retrospectively from local Git history. The successful route, if accepted, is a recovered development trajectory, not a fresh task result or proof of heterogeneous model collaboration.

The original observer suite contains a UUID-shaped tail fixture that conflicts with the task's explicit 32-hex tail contract. That fixture was retained as a recorded incompatibility; the final canonical suite substitutes the valid-tail contract. A full original-suite preservation claim would be false. The caller-error check extends the 39-test reference qualification; the retained strong-model artifact passes all 41 and is the positive control for that extension.

Costs are client estimates from pinned gateway catalog prices, not invoices. Cache-neutral figures remove reported cache-read/write effects. Local verification, fixture development, and review are unpriced. Separate failed exploratory runs remain in the machine-readable report and are not hidden inside a favorable lineage comparison.

No production routing or deployment behavior changes in this report.

## Reproduce the saved artifacts

Use a disposable checkout at the source revision above, Node 24.22.1 on Linux ARM64, and the source revision's frozen dependencies. The native study reused an existing container image and cached `toml-eslint-parser` 1.0.3; it made no package downloads. Materialize each candidate's three `files` entries exactly, without normalizing line endings. Copy all seven probe files from `benchmarks/fusion/probes/queue-creation/` into that checkout's `test/` directory, and create an empty `.artifacts/` directory for the CLI fixture.

```sh
node --check scripts/deploy-queue-observation.mjs
node --check scripts/deploy-train.mjs
node --check scripts/observe-deploy-queue.mjs
node --test test/cli.test.mjs test/deploy-queue-observation.test.mjs \
  test/deploy-train.test.mjs test/heldout.test.mjs \
  test/preservation.test.mjs test/public.test.mjs test/error-contract.test.mjs
```

The file named `heldout.test.mjs` retains its historical name; its three cases were public in the final recovery. The fresh-output CLI case uses fixture credentials, a fake fetch implementation and a fake socket. Native qualification ran with networking disabled and the source/tests mounted read-only. No live provider or deployment request is part of this test command.

Next evidence required: freeze a repair policy and its public contract before attempting a different task, retain untouched tests, and count the complete workflow cost including rejected calls. This sequence cannot establish that prospective result.

## Retained development sequence

| Stage | New calls | New estimated cost | Result |
| --- | ---: | ---: | --- |
| Initial anchored creation pair | 8 | $0.009864 | Both cheap paths failed the public suite; strong path skipped |
| Saved-operation recovery | 4 | $0.003617 | Failed; a worker invented source line breaks |
| Cheap line-range joint path | 2 | $0.002936 | Failed; correction did not compile |
| Strong line-range control | 2 | $0.051969 | Failed the public suite |
| Public test source supplied | 3 | $0.038251 | Both public passes; both failed 2 canonical checks; cheap artifact also lost an exported return value |
| Return-value preservation recovery | 5 | $0.008990 | Ended at 34/35 public checks |
| Timing recovery plus strong control | 2 | $0.042135 | Cheap 37/38 canonical; strong 38/38; review found cheap CLI input/error gaps |
| Interface recovery | 4 | $0.008240 | Ended at 38/39; retained syntax failure and stage-label regressions |
| Literal stage-label correction | 1 | $0.002311 | Passed 39/39; review found unsanitized outward errors |
| Caller-error correction | 1 | $0.002382 | Passed 40/40; review found a prefix-trust bypass |
| Error-identity correction | 1 | $0.002516 | Passed 41/41; independent review found no remaining P1/P2 issue |

Costs in this table are incremental and disjoint. The eventual recovery lineage includes only its own ancestors; total exploration includes every row and the final repair. Neither number may be substituted for the other.

## Runtime used

This study exercised the opt-in [file workspace](../../scripts/fusion-file-workspace.mjs) and [gateway file repair](../../scripts/fusion-gateway-file-repair.mjs) paths. The enabling changes landed in [#1917](https://github.com/openclaw/clawrouter/pull/1917), [#1918](https://github.com/openclaw/clawrouter/pull/1918), [#1919](https://github.com/openclaw/clawrouter/pull/1919), and [#1920](https://github.com/openclaw/clawrouter/pull/1920).

They provide explicit file creation, complete-candidate verification, scoped corrections, saved-operation resumption and line-range input normalization. This report adds evidence and regression probes; it does not change the default router or promote an experimental policy.

Shared autoreview was attempted but unavailable because the local Codex configuration was rejected before a validated report. The final component received a separate read-only source review; this is not an autoreview success claim.
