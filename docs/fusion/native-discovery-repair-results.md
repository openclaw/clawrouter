# Native discovery and repair completed a known CLI task

The opt-in Fusion CLI discovered the affected source files, generated a repair,
recovered one rejected edit, and passed native Go verification. The run used
GPT-6 Luna throughout and cost **$0.006098** in gateway client estimates. This
qualifies the integrated workflow on one known task; it does not establish a
quality or cost advantage over a matched baseline.

[Machine report](../../benchmarks/fusion/native-discovery-repair-report.json).

| Check | Original | Selected repair |
| --- | ---: | ---: |
| Public behavioral cases | 14/18 | 18/18 |
| Task-compatible upstream test events | Not scored | 14/14 |
| Skipped upstream events | Not scored | 0 |

The task is [CLI pull-request state handling](https://github.com/cli/cli/pull/3351)
at `216cfb631f6d1b34e7fc0529344fa367faee59c6`. Branch lookup omitted the old
`closed` boolean. The repair makes the reopen, close and ready commands use
`OPEN`, `CLOSED` and `MERGED` state when deciding whether to mutate a pull request.
It retains the unused legacy API field; it is not a byte-for-byte reproduction
of the upstream patch.

## What ran

The runtime was pinned at
`6347331470144c2ce0f19ac9ea00d20c9d8d59b4`, including the
[CLI discovery handoff](https://github.com/openclaw/clawrouter/pull/1992) and
[selector feedback](https://github.com/openclaw/clawrouter/pull/1993).

Discovery received the original task text, public requirements covering the
three commands, and a read-only search interface over 409 eligible files from
the 414-file snapshot. Tests, fixtures and non-Go files were protected. No
editable filename roster was supplied. In eight calls, it selected the three
command files. Workers could also inspect the selected read-only context.

Three workers generated edits. Two batches were admitted immediately; the close
command batch failed because its source anchor was not unique. One additional
Luna call corrected that batch using the admission feedback. The composed
candidate then passed compilation and all 18 public cases. No fallback or
stronger model was called.

| Calls | Count | Estimated USD |
| --- | ---: | ---: |
| Discovery | 8 | 0.003736 |
| Workers and admission repair | 4 | 0.002362 |
| Total | 12 | 0.006098 |

All 12 calls settled, with raw responses retained and joined to the ledger by
request hash and router request ID. Discovery and repair used one ledger. The
case cap was $2, with a conservative maximum of $1.8048 for 25 bounded requests.
These figures use the pinned gateway pricing catalog, not an invoice.

## Native verification

Independent public tests exercised branch and numeric selectors across all
three PR states. They checked errors, query count, mutation count and mutation
targets through the existing command constructors and mocked HTTP transport.
The public workspace excluded obsolete original test files only in the three
target packages. The original snapshot was unchanged.

The selected repair was then frozen and graded in a separate workspace with the
complete upstream test patch. All 14 upstream test events passed, with no skips.
The reference repair had passed both verification routes before inference;
reference edits and evaluator data were never sent to the models.

Each native run used the existing Go toolchain and container image, read-only
source/module mounts and a separate writable build cache. Containers were
confirmed removed. The source inventory, fixtures, runtime and verifier were
hashed before inference. Compiler-rejection checks also covered plain Go build
failure output, setup failure and an empty apparent success.

The module cache combined four existing qualified caches before fetching any
missing versions: 212 zip versions were reused and 24 missing historical
versions were checked against `go.sum`. No model, image or toolchain download,
new host, or GPU allocation was needed.

## Limits

This task had already been inspected during discovery pilots. It is a known-task
development qualification, not a fresh held-out result. The workers all used the
same small model, so the run does not measure complementarity between providers.
There is no matched single-model baseline and no evidence of general savings.
The successful admission retry demonstrates recovery of one rejected edit;
it does not by itself establish a comparative task-quality gain.

No production deployment or default routing policy changed. The next useful
comparison is a frozen set of new tasks, with complete native suites and matched
cost caps for Fusion and the baseline.
