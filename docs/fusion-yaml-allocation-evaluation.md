# Runtime allocations of passing YAML repairs

All nine distinct, functionally passing repairs from the [grounded-planning trial](fusion-planning-evaluation.md) produced the same allocation counts. On the largest measured input they used **7,257 allocations per call**, compared with **5,174** for the upstream reference fix: **40.3% more allocations**. The output bytes matched exactly. This is a secondary runtime-quality result; the original negative fusion result is unchanged.

[Machine-readable results](fusion-yaml-allocation-results.json) contain every candidate identity, measurement and receipt hash. The [complete benchmark test](fusion-yaml-allocation-test.go.txt) is included. Candidate sources and raw native receipts are omitted, so this is not a standalone reproduction package.

## Measurement

The benchmark builds one document containing a mapping, an anchored string and aliases. It varies the number of additional mapping entries across 16, 128 and 1,024; total mapping entries are 17, 129 and 1,025. Scalar strings include numeric-looking values. Graph construction happens outside measurement.

For each input, `testing.AllocsPerRun(20, ...)` measures repeated `yaml.Marshal` calls on the same pre-built graph, after a baseline call and the helper's warmup. Each measured output must match the baseline. The receipt records allocations per call, output length and SHA-256. The macOS/arm64 Go 1.27.3 host compiler cross-compiles the test for Linux/arm64; the binary runs in the same pinned Linux/arm64 image as functional qualification. The result JSON labels the host compiler and benchmark target separately. Source closure, fixtures, toolchain and image are checked for every receipt.

| Repair | 16 additional entries | 128 additional entries | 1,024 additional entries |
| --- | ---: | ---: | ---: |
| Original, fails the immutability regressions | 75 | 302 | 2,097 |
| Upstream reference fix | 97 | 581 | 5,174 |
| Every passing model repair, nine distinct outputs | 142 | 856 | 7,257 |

All 11 implementations produced identical output hashes and lengths at each size. Counts for the model repairs were 46.4%, 47.3% and 40.3% above the reference, respectively. Lower original counts do not make the buggy original a valid replacement. Reusing its graph can also retain mutations from earlier dumps; its counts are contextual, not a correctness-qualified target.

## Coverage and accounting

Every distinct passing candidate was selected before allocation execution: two direct Luna repairs, three direct Sol repairs, two Sol-plan-to-Luna repairs, and two Luna-plan-to-Luna repairs. The original functional trial's three failing candidates were excluded from this passing-repair audit. No new model calls or source downloads were made.

Eleven retained native runs measured the two controls and nine candidates. One preceding native run passed but its output was discarded by the harness's default passing-test compaction. Its receipt and failure were preserved; no allocation values were inferred from it. An explicit bounded passing-output option fixed collection, and a revised protocol recorded eleven replacement runs, twelve total. Eight focused harness checks and independent code review passed. Saved receipts were audited without rerunning native tests.

## Consequence

Functional success alone did not distinguish the implementations' allocation cost. Both direct and planned repairs shared the measured overhead, so this audit establishes no fusion advantage. It also does not establish statistical equivalence outside these deterministic inputs, latency, total allocated bytes, race safety or generalization to another bug.

Use allocation feedback as a development constraint for the next refinement experiment, while retaining all correctness tests and an unchanged-candidate control. Any gains on this already-exposed task must be reported as development results. A separate, prospectively selected task is still needed to qualify a routing policy.

A [subsequent refinement experiment](fusion-allocation-refinement.md) tested allocation feedback and separately replayed rejected line anchors using exact unique-search recovery.
