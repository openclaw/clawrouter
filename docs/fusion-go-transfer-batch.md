# Cheap-first repair across two Go libraries

This batch extends the [Strcase comparison](fusion-strcase-transfer.md) with two independently pinned libraries: [go-shellwords v1.0.12](https://github.com/mattn/go-shellwords/tree/973b9d5391598d4ee601db46fa32f6e186a356ac) and [go-semver v0.3.1](https://github.com/coreos/go-semver/tree/c16f28124668daf02b2a32a431dec2f183977ffc).

The shellwords task fixes environment lookup when Unicode makes rune indexes diverge from byte offsets. The SemVer task fixes precedence when a numeric prerelease identifier overflows a machine integer. The [shared fixture generator](fusion-go-transfer-contracts.md) provides disjoint public and hidden cases.

## Original-source qualification

| Source | Original suite | Public mismatches | Hidden mismatches |
| --- | --- | ---: | ---: |
| shellwords | 19 top-level tests, 26 recorded results pass | 3 / 4 | 64 / 69 |
| semver | 12 tests and examples pass | 2 / 3 | 36 / 464 |

All original tests were retained. The shellwords suite requires a real Go CLI and its `_example/pipe.go` fixture. A local Go 1.27.3 bootstrap supplied a Linux arm64 runtime; no model or container image download was needed. SemVer retained its original `go.mod`, `go.sum`, YAML tests and example. Its pinned legacy `check.v1` dependency required a 39,844-byte archive; the original checksum-bound archive and separate synthetic module metadata were verified before execution.

Qualification resumed after cache and legacy metadata failures by preserving completed shellwords receipts and running only the unfinished SemVer checks. Those harness failures did not count as task or model failures.

## Prospective comparison

Each task receives an independent Luna draft and a Sol draft from the same original source, requirements and public cases. Only the named implementation file is editable. When the Luna draft fails the public gate, a Luna repair and a Sol repair receive identical copies of that draft and its public feedback. When Luna passes, both repair arms are skipped. All generation decisions precede hidden grading.

Recorded-input exclusion runs before paid generation. It checks the campaign history, not model pretraining. These two selected tasks are not a representative sample, and published hidden fixtures cannot support a new unseen comparison after exposure.

## Results

| Source and draft | Original results | Public cases | Hidden cases | Generation estimate | Cache-normalized estimate |
| --- | ---: | ---: | ---: | ---: | ---: |
| shellwords Luna | 26 pass | 4 pass | 69 pass | $0.000794 | $0.000673 |
| shellwords Sol | 26 pass | 4 pass | 69 pass | $0.014396 | $0.011990 |
| semver Luna | 12 pass | 3 pass | 464 pass | $0.001166 | $0.001057 |
| semver Sol | 12 pass | 3 pass | 464 pass | $0.017539 | $0.015353 |

Both cheap drafts passed their public gates, so all four conditional repair calls were skipped. The subsequent original and hidden checks passed for every saved draft. This is evidence for inexpensive first attempts on these two tasks; it does not show a multi-model quality improvement because neither repair arm ran.

The two Luna drafts cost an estimated **$0.001960** together, versus **$0.031935** for the two independent Sol controls. Cache-normalized estimates are $0.001730 and $0.027343, respectively: about **94% less** for the same covered correctness result on this selected batch. All four physical calls cost an estimated **$0.033895** combined.

These are usage-based estimates from pinned tariffs, not verified provider invoices. Normalization prices all input tokens at the uncached rate. Native compute, evidence scans and independent code-review usage are excluded. No latency or runtime-performance advantage is claimed.

The [results manifest](fusion-go-transfer-results.json) records costs, usage, source and fixture evidence, skipped arms and native outcomes. Candidate checks used 12 native runs. Source qualification preserved three completed shellwords receipts and performed four SemVer checks, including dependency bootstrap. No hidden result was returned to generation or used to select a draft.

The saved patches are [shellwords Luna](fusion-shellwords-cheap.patch), [shellwords Sol](fusion-shellwords-strong.patch), [semver Luna](fusion-semver-cheap.patch) and [semver Sol](fusion-semver-strong.patch). They apply directly to the pinned original sources. This extends the observed cheap-first result from Strcase to two further libraries; three deliberately selected tasks still do not establish a general success rate or justify a production default.

## Reproduction

Use the pinned upstream commits above. Preserve each original license: [shellwords](fusion-shellwords-LICENSE.txt), [semver](fusion-semver-LICENSE.txt). Follow the [fixture generator instructions](fusion-go-transfer-contracts.md), running public and hidden fixtures separately with the untouched original suite. Require zero mismatches and matching answer hashes.

The qualification runtime used Go 1.27.3 with Linux arm64 test binaries. Original shellwords tests additionally require a working Go command and the original example directory. This batch does not change router defaults or deploy a production policy.
