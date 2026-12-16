# Mergo refinement: apparent gains failed added compatibility checks

The refinement workflow reached a second library, Mergo. Two of three cheap-model chains improved public allocation counts, and one met the frozen held-out target. **No improved selection passed all later compatibility probes.** The unchanged baseline remains the qualified result.

The six calls cost **$0.012784**. [Machine-readable results](fusion-mergo-refinement-results.json) retain original scores, costs and separate post-hoc findings. Raw candidate source and execution receipts remain private; this is not a standalone reproduction package.

## Source and frozen checks

The source is [Mergo v1.0.2](https://github.com/imdario/mergo/tree/7b33b2b01026fbbbbfcfbb1ee2c9c0a5e0c9a9f7), module `dario.cat/mergo`. The already-cached archive was checked against its byte hash, cached Go checksum record, cached origin commit and the release Git tree. Two metadata requests consumed 8,151 bytes; no archive or model download was needed.

Recorded-input exclusion checked both `dario.cat/mergo` and `imdario/mergo` across 30,390 evidence files. It found no source or identifier overlap in the three editable production files. This concerns recorded campaign inputs, not model pretraining. The comment-only `doc.go` was retained for native compilation and excluded from model input.

All **88 original tests and 98 terminal test events** passed baseline qualification. The existing two JSON test fixtures were staged and hash-bound separately from source. [Public allocation fixtures](fusion-mergo-public-test.go.txt) use batches of 4 and 16 simple struct merges. [Held-out fixtures](fusion-mergo-heldout-test.go.txt) use 8 and 64 nested merges with nonempty destination defaults.

Measurement uses `testing.AllocsPerRun(20, ...)`. It includes fresh destination/output construction and `Merge` calls; source construction, output checks and hashing occur outside the measured closure. Each fixture checks expected values and source preservation. These are allocation counts, not latency or allocated-byte measurements.

Before generation, the [configuration fixture](fusion-mergo-configuration-test.go.txt) qualified 1,024 cases covering eight shapes, seven Boolean options, Merge/Map behavior and transformer calls, plus a separate cyclic identity test. Two baseline runs matched. A deliberately disabled `WithOverride` produced 72 detected differences, confirming sensitivity to that mutation.

## Fixed trial

Three chains each used two Luna calls with medium reasoning and an 8,192-token output limit. The landed [refinement helper](fusion-verified-refinement.md) kept the best verified artifact and made the previous proposal available for repair. Every accepted proposal needed independent production compilation, all original/public tests, matching measured outputs, all frozen configuration snapshots, and a componentwise public allocation improvement.

First-step selections were retained as direct controls from the same calls. All public selections were saved before held-out evaluation. The target was at least 10% fewer allocations on **each** held-out profile while passing the frozen checks.

| Final selection | Public allocations, 4 / 16 | Held-out allocations, 8 / 64 | Frozen target | Added probes |
| --- | ---: | ---: | --- | --- |
| Unchanged release | 30 / 114 | 130 / 1,026 | Baseline | Pass |
| Chain 0 | 30 / 114 | 130 / 1,026 | Fail | Pass; unchanged baseline |
| Chain 1 | 6 / 18 | 122 / 962 | Fail | Fail |
| Chain 2 | 10 / 34 | 66 / 514 | Pass | Fail |

Chain 0 changed the type of an internal function argument used by the original tests, so both proposals failed test compilation. Chain 1's large public improvement mostly did not transfer to the nested workload. Chain 2's allocation reduction transferred, but its behavior did not survive broader checking.

The six physical calls had unique response and client request IDs and settled usage. The conservative reservation was $0.189255. Cache-neutral input repricing gives $0.013647; this is not another charge. The trial used 13 native runs and six candidate production builds, plus the initial baseline production build. Six earlier native runs qualified the allocation and configuration baselines.

## What source review found

The [added probes](fusion-mergo-compatibility-test.go.txt) were designed after inspecting the selected code. They test option callbacks on invalid input, transformer calls for zero-size fields, shared scalar pointers and cyclic slice appends. Four native runs checked the unchanged baseline and every distinct selected artifact.

- Chain 1's first selection changes zero-size transformer callback counts. Its final selection also moves argument validation ahead of option callbacks.
- Chain 2 changes zero-size callback counts, overwrites a shared scalar pointer differently, and appends twice while traversing a cycle where the baseline appends once.
- The unchanged baseline passes all four probes.

The initial cycle test verified termination and identity, but missed duplicate work within a cycle. The initial transformer cases used ordinary fields and missed shared addresses of zero-size fields. These are real coverage gaps. The added results remain separate from the original trial scores; the probes were not a predeclared holdout.

## Consequence

The [follow-up repair study](fusion-mergo-repair.md) records four rejected repairs and a broader, independently frozen alias challenge.

The workflow can find large allocation reductions, but that is insufficient evidence of a correct optimization. This transfer attempt has no improved artifact qualified by the expanded checks. Keep the baseline and make the added contracts part of any repair trial before spending on more samples.

This remains one library and three chains from one provider family, with finite hand-written checks. No general equivalence, production policy, race-detector or multi-platform claim follows.
