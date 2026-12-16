# Graph-copy collaboration study

This study extends the [two-library cheap-first comparison](fusion-go-transfer-batch.md) with a larger capability task: preserve reference topology while deep-copying an object graph. The pinned source is [copystructure v1.2.0](https://github.com/mitchellh/copystructure/tree/d4ce1f938f7a7ea2a40bff4544b56be9c00b5e84), with its [license](fusion-graph-copy-LICENSE.txt).

This is a requested capability extension, not a claim that the upstream documentation promised cycle support. Repeated pointers, maps and identical slice views should share one fresh copied allocation; cycles should close within that copied graph. Distinct input allocations should remain distinct. Existing APIs, source isolation, nil values, struct tags, custom copiers and locking behavior must continue to work. Overlapping slice views with different bounds are outside this task.

## Why these controls

[GitHub's current Fusion documentation](https://docs.github.com/en/copilot/concepts/models/copilot-fusion) describes single-model, cascade and critique execution patterns. This experiment tests fixed, inspectable workflows; it does not implement or evaluate GitHub's selector.

[PATSSEL](https://aclanthology.org/2026.findings-emnlp.2173/) motivates comparing repair with fresh regeneration rather than assuming repair is always preferable. The [diagnose-and-repair preprint](https://www.preprints.org/manuscript/202611.1154), which is not peer-reviewed, motivates testing a stronger model's diagnosis followed by a cheaper model's repair. These papers supply hypotheses and controls, not evidence for the results of this study.

Each workflow starts from the same source and public contract. Independent Luna and Sol drafts run first. Only a failed Luna public gate enables the following additional arms:

| Arm | Information and execution |
| --- | --- |
| Luna self-repair | Initial Luna draft and its public feedback |
| Luna regeneration | Fresh request from the original source and public contract |
| Sol patch repair | Same initial Luna draft and public feedback as self-repair |
| Sol diagnosis → Luna repair | Sol produces diagnosis rather than replacement code; Luna receives that diagnosis, the initial draft and the same public feedback |

All generation and public-gate decisions precede hidden grading. If the initial Luna draft passes, all conditional calls are skipped. Each reported workflow cost includes its initial draft and any subsequent calls. A malformed diagnosis fails that workflow and remains charged. Different costs are reported explicitly; this is not a matched-budget superiority claim.

## Original-source qualification

All 52 original tests and examples pass. The untouched source fails all four public checks and 12 of 14 disjoint hidden checks. The cases cover alias identity, cycles through several reference types, source isolation, copy tags, configured copiers and lock release.

Each graph case executes in a separate child test process. A stack overflow, panic or timeout becomes a failed case instead of destroying the parent test receipt. The child has a one-second Go test timeout, a 1.5-second process watchdog and a 256 KiB stack limit. Those limits bound this experiment; they are not production performance requirements. Slow environments may need a separately recorded qualification with different limits.

The source archive, upstream tree and dependency checksums were verified. Original tests, examples, `go.mod`, `go.sum` and the cached `reflectwalk` dependency were retained. The recorded-input scan checks prior campaign inputs; it cannot establish absence from model pretraining.

## Reproduce the contracts

Generate fixtures into the pinned upstream checkout:

```sh
node scripts/fusion-graph-copy-contract.mjs public > /path/to/copystructure/fusion_graph_test.go
```

Run `go test -count=1 -v ./...` there with Go 1.27.3. After candidate generation is complete, replace the same fixture with the `hidden` output and run again. Keep the original suite in both runs. A contract pass requires the expected case count, zero mismatches and equal actual/expected answer hashes in the `FUSION_GRAPH_CONTRACT` row.

The generator and both splits are public. Once supplied to a model, they no longer constitute unseen evaluation material. Passing this finite matrix does not establish correctness for all Go values, every graph topology, concurrent input mutation or all custom copier implementations.

The separate [named-pointer fixture](fusion-graph-copy-named-pointer_test.go.txt) checks that named pointer types survive at the root and inside structs and maps. Copy it into the upstream package as a `_test.go` file to run its three checks. It is a later addition to the contract set; do not treat it as part of an earlier frozen evaluation.

The [recorded results and subsequent critique study](fusion-graph-copy-results.md) preserve the initial outcomes and distinguish the later validators and repairs.
