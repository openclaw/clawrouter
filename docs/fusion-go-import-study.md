# Same-name contact import comparison

All three policies passed all three full-suite trials. The cascade used
47.6% less model cost than strong-only, but took 13.0% longer overall.
Cheap-only was cheaper and faster than both. This experiment does not show
an added-quality benefit from Fusion.

## Task and qualification

The [original Clawdex change](https://github.com/openclaw/clawdex/commit/d2b9bfeb7df6392a25c5045995bc163c15b7f967)
keeps same-name contacts with distinct identities from the same source
separate, while preserving stronger identity matches. The campaign exposure
check found no earlier model requests for this task or its exact parent.
This does not establish absence from model training data.

The required Crawlkit version was missing from the local module cache.
Reconstructing its existing Git objects matched both checksums in the task's
original `go.sum`: the complete module and `go.mod`. No downloads were needed.
The isolated dependency cache passed module verification and a native smoke
test on the existing runtime.

Before inference, the original source rows were split by their `source`
labels. Apple and Discord were public; Google and X were withheld. Public
checks also retained all twenty-five unchanged functions in `store_test.go`
and the added identity-preservation test. No assertions were rewritten.

The parent failed and the reference passed each partition: 29 public
observations, 3 withheld observations, and 31 full observations across
27 functions. The public and full suites overlap; these are not separate
independent tasks. The complete test source was retained for final grading.

## Results

Each policy had a three-call ceiling and stopped on a public pass:
cheap → cheap → cheap, strong → strong → strong, or cheap → cheap → strong.
Three rotated draws used the same initial source, public checks, models,
and frozen tariffs. Full grading ran after all inference.

| Policy | Full passes | Calls | Model cost (USD) | Total workflow time |
| --- | ---: | ---: | ---: | ---: |
| Cheap-only | 3/3 | 3 | $0.005874 | 40.842 s |
| Strong-only | 3/3 | 3 | $0.058758 | 54.699 s |
| Cascade | 3/3 | 6 | $0.030801 | 61.802 s |

The cascade's first draw failed both cheap attempts before the strong
fallback passed. That workflow cost $0.024996, compared with $0.020256
for its strong-only control. The second cascade draw passed after two cheap
calls; the third passed after one. All cheap-only controls passed after one
call. These different draws must not be treated as identical starting drafts.

The predefined per-round cost gate failed in the first draw, so the
development-lead flag remains false despite lower aggregate cascade cost.
Cheap-only cost 90.0% less than strong-only on this task. The evidence supports
cheap-first evaluation here; it does not show a quality gain, establish an
optimal router, or justify changing production defaults.

Times include inference and public verification, excluding initial
qualification, reused warmup, and later full grading. No tests were skipped;
all nine final receipts contain the full 31 observations.

## Audit and budget

The [complete data](fusion-go-import-study.json) includes every call's usage,
cost, public outcome, full outcome, timing, and source/result hashes.
Stage journals, requests, responses, and cumulative balances were reconciled.
Costs were independently recomputed from usage using integer nanodollars.
Cache-neutral costs remain separate from call charges.

Twelve calls cost **$0.095433**. Campaign spend is **$338.432733** of **$400**,
leaving **$61.567267**, with no outstanding reservation. The native
`autoresearch-swarm` budget ledger replayed the twelve charges in memory and
agreed with those balances; duplicate settlement, changed-payload rejection,
and overspend checks passed. The existing Fusion harness executed the model
calls; the full Swarm runner remains unconnected.

This remains one historical task with three draws per policy. Production
routing and Fusion defaults are unchanged.
