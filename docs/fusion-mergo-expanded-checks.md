# Mergo repair: wider checks reject a 55% allocation gain

A cheap-model repair passed the original acceptance gate and reduced held-out allocations by 55.4% and 56.1%. It then failed 45 of 528 separate alias/cycle cases and two source-review probes. **No improved artifact is qualified by the expanded checks.** Keep the unchanged baseline.

This continues the [internal-contract repair study](fusion-mergo-repair.md). The new work used four Luna calls costing **$0.015680**, with no downloads or new compute resources. [Machine-readable results](fusion-mergo-expanded-results.json) separate original scores from subsequent findings.

## Repair progression

Two calls supplied the original internal function contract and its test explicitly. Both proposals compiled and passed original tests plus 1,024 configuration cases. The first failed shared-scalar and cyclic-append checks; the second repaired the shared scalar but still appended twice through a cycle. The baseline was retained.

A second two-call continuation reconstructed that last rejected proposal from the recorded responses, checking stage source hashes, response journals and prior audit bindings. The first proposal failed zero-size and cycle checks. The second passed all original/public tests, configuration snapshots and the four compatibility probes used for selection.

| Selection | Public allocations, 4 / 16 | Held-out allocations, 8 / 64 | Original acceptance | Broader qualification |
| --- | ---: | ---: | --- | --- |
| Release baseline | 30 / 114 | 130 / 1,026 | Pass | Pass |
| Internal-contract chain | 30 / 114 | 130 / 1,026 | Baseline retained | Baseline retained |
| Cycle-repair first step | 30 / 114 | 130 / 1,026 | Baseline retained | Baseline retained |
| Cycle-repair final step | 10 / 34 | 58 / 450 | Pass | Fail |

The held-out target required at least 10% fewer allocations on each profile. The final step met it with identical measured output. The metric still includes destination construction and Merge calls, not latency or allocated bytes. These are sequential development attempts on one exposed source, not independent trials or evidence of a model ranking.

## What broader checking caught

The previously frozen [528-case challenge](fusion-mergo-alias-test.go.txt) was not in these worker prompts. Two audited baseline receipts were reused only after matching complete source, fixtures, image, toolchain and receipt hashes. Their validity and snapshot equality were checked again. Two new native runs covered the selected repair and its rejected seed.

The selected repair disagreed with the baseline in **45 cases**; its incoming seed disagreed in 49. A passing root-cycle example was not sufficient to establish shared-pointer and option behavior across the matrix.

Source review then identified two additional branches. The [new probes](fusion-mergo-postrepair-test.go.txt) were designed after inspecting the selected code and are explicitly post-hoc:

- For a non-pointer destination, the baseline rejects the call before executing option callbacks. The candidate runs those callbacks first.
- For a self-cycle nested in a child struct, the baseline appends once. The candidate's root-only tracking appends twice.

The baseline passed both; the selected repair failed both. These findings do not rewrite its original score. They disqualify it under the broader contract.

## Cost and limits

The four calls used 13 native checks and four production builds. The separate alias and post-repair probes added four native runs, reusing two earlier baseline receipts. No model calls were added for those probes. Including the earlier six-call search and four-call repair trial once, the Mergo search cost is $0.089299 through these results.

The useful result is a stricter acceptance contract and a verified continuation path for rejected proposals. Performance improvements remain provisional until behavior survives broader checking. Raw responses and native receipts remain private; published fixture code and hashes are not a standalone reproduction package. No deployment or routing default changes follow from this report.

The [subsequent repair](fusion-mergo-qualified-repair.md) retains the allocation gain while passing the expanded checks.
