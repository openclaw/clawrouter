# Mergo repair: internal test contracts still matter

Four repair attempts failed original-test compilation. Both the Luna→Luna and Sol→Luna chains retained the unchanged baseline. **No improved artifact was selected.** The calls cost $0.060835; using a stronger first worker did not fix this example.

This follows the [initial Mergo study](fusion-mergo-refinement.md). Both chains started from the same rejected optimization, with its compatibility failures supplied as feedback. The four additional compatibility probes became acceptance gates, alongside original tests, public allocation output, 1,024 configuration snapshots and independent production compilation. The second worker received its chain's rejected proposal and verification feedback through the opt-in previous-attempt context.

## What failed

The original `pr211_2_test.go` calls the unexported `deepMerge` function with `map[uintptr]*visit`. All four proposals broke that contract: three changed its argument type; the other removed `visit`. Production compilation passed, but compiling the original tests failed. The verifier rejected every proposal before configuration and compatibility execution.

| Chain | Steps | Call cost | Selected public allocations | Selected held-out allocations |
| --- | --- | ---: | ---: | ---: |
| Luna→Luna | Rejected, rejected | $0.007559 | 30 / 114 | 130 / 1,026 |
| Sol→Luna | Rejected, rejected | $0.053276 | 30 / 114 | 130 / 1,026 |

The selected counts are baseline counts, not measurements of rejected proposals. All public selections were recorded before held-out evaluation. There were four native test attempts and four independent production builds; baseline receipts were reused. Each of the four physical calls had a distinct client and provider request ID and settled usage. The maximum reservation was $0.299504. Cache-neutral input repricing totals $0.054369 and is not another charge.

This is one development example per chain, in a fixed order, from one provider family. It establishes neither a model ranking nor a population success rate. The practical correction is to include the original internal-contract test in the next worker's context and state the required signature explicitly.

## A broader alias challenge

The [528-case fixture](fusion-mergo-alias-test.go.txt) was designed and hash-frozen before inspecting these repair outputs. It was not supplied to the workers. It varies pointer and interface fields, shared or distinct source/destination pointers, zero and nonzero integers, override, dereference and transformer options, plus 16 cyclic slice cases. Snapshots record values, dynamic types, alias identity, source preservation, errors and transformer calls without recording raw addresses.

Two baseline runs matched all 528 snapshots. Because all repair selections were the baseline, this checks repeatability rather than generalization by a new repair. A third run used the previously rejected fast seed as a negative control, selected after the repair outcome. It executed successfully but differed in **58 cases**, including a default merge where the first shared destination remains zero and a later source is nonzero. The challenge cost no model calls or inference spend.

The fixture is a finite behavioral challenge, not a proof of equivalence. The failed seed and the absence of an accepted repair remain visible in the [machine-readable results](fusion-mergo-repair-results.json). Raw model outputs and native receipts remain private; the published fixture and hashes do not constitute a standalone reproduction package.

The [next repair study](fusion-mergo-expanded-checks.md) records a larger allocation gain rejected by the broader behavioral checks.
