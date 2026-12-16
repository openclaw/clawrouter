# Indexed memo lookup for graph copying

The [previous graph-copy candidate](fusion-graph-copy-results.md) passed its correctness checks but scanned all saved references on every memo lookup. This follow-up replaces that scan with an address index, retaining the existing alias and pointer-conversion behavior.

The new candidate passed all **52 original tests and 30 added cases**. On the largest measured graph, it reduced median copy time from **67.67–70.57 ms to 1.93 ms**: about **35× faster** using the smaller old measurement. This is a local measurement on one repeated-reference workload, not a general performance guarantee.

## Measurement

Each graph contains distinct nodes with two references to each node. The fixture validates the original references and values before and after every copy, and checks that copied references share the correct new nodes. A deliberately mutating implementation was rejected in a separate oracle check.

Each size has one warmup and three measured copies. Explicit garbage collection and validation run outside the timer. The candidate comparison ran in the fixed order **old → indexed → old**, using the same Go 1.27.3 compiler, Linux arm64 image and sandbox resource settings.

| Distinct nodes | Old before, median ms | Indexed, median ms | Old after, median ms | Conservative speedup |
| ---: | ---: | ---: | ---: | ---: |
| 256 | 0.342 | 0.125 | 0.371 | 2.7× |
| 512 | 1.219 | 0.239 | 1.180 | 4.9× |
| 1,024 | 4.417 | 0.427 | 4.473 | 10.3× |
| 2,048 | 17.473 | 0.923 | 17.591 | 18.9× |
| 4,096 | 70.567 | 1.935 | 67.672 | 35.0× |

The conservative speedup divides the smaller old median by the indexed median. At 4,096 nodes, the old measurements differed by about 4%. Increasing indexed input size fourfold from 1,024 to 4,096 increased median time about 4.53×; the old candidate's corresponding increase was about 15–16×.

The frozen local gate required at least 2× improvement at 4,096 nodes, no more than 8× growth over the fourfold input increase, and no more than 2× disagreement between the old measurements. All three conditions passed. The [manifest](fusion-graph-scale-results.json) retains every sample, median, receipt hash and threshold result.

An earlier baseline also measured the direct Sol candidate at about 1.03 ms for 4,096 nodes. That candidate still has the typed-view failures documented in the earlier report. Its time describes this shared workload, not a correctness-equivalent implementation.

## Change and cost

Memo entries are now indexed by reference kind, address and slice bounds. Compatibility checks inspect only the entries in that address bucket, retaining the conversion rules needed for differently named views. The old map is also retained, so this experiment does not claim a memory reduction. Buckets with many distinct views still require a local scan.

One Luna request produced the change for an estimated **$0.002507**. Including the earlier contributing draft, critique and repairs, the workflow estimate is **$0.047559**, compared with **$0.054229** for the direct Sol draft. Cache-normalized estimates are **$0.041329** and **$0.050253**. These estimates exclude native computation, test development and independent review; they are not verified provider invoices or matched-information comparisons.

The [full indexed patch](fusion-graph-copy-indexed.patch) applies to the pinned [copystructure source](https://github.com/mitchellh/copystructure/tree/d4ce1f938f7a7ea2a40bff4544b56be9c00b5e84). The [incremental patch](fusion-graph-copy-memo-index.patch) applies after the earlier [normalized patch](fusion-graph-copy-final.patch). Both were reconstructed against their exact recorded base and produce the same final source. Retain the upstream [license](fusion-graph-copy-LICENSE.txt).

## Reproduce

After applying a candidate to an upstream checkout, generate the benchmark:

```sh
node scripts/fusion-graph-scale.mjs fixture > /path/to/copystructure/fusion_graph_scale_test.go
```

In that checkout, capture one run with:

```sh
go test -json -count=1 -run '^TestFusionGraphScale$' . > old-before.jsonl
```

Repeat with the indexed candidate and then the old candidate again, producing `indexed.jsonl` and `old-after.jsonl`. From this repository, compare the captured streams:

```sh
node scripts/fusion-graph-scale.mjs compare old-before.jsonl indexed.jsonl old-after.jsonl
```

The helper accepts complete Go JSON streams or native receipt objects and validates the case dimensions, samples, medians and successful test outcome. It does not independently authenticate supplied files or bind them to source commits. The published experiment used the pinned native harness for that binding.

Run the original suite and all fixtures from the [correctness report](fusion-graph-copy-results.md) separately. The timing gate does not replace those checks. Allocation counts, contention, deep recursion, different reference distributions and other machines remain unmeasured. No router default or production deployment changed.

A [matched-feedback follow-up](fusion-graph-matched-results.md) gives direct Luna and Sol the accumulated public specification. Direct Sol closes the earlier correctness gap; direct Luna still fails four checks. The recorded cost comparison remains limited to this exposed development task.
