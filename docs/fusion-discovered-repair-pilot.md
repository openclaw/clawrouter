# Discovery-based repair pilot

Neither repair passed the frozen canonical oracle. Both passed the original
tests. Neither result alone establishes end-user correctness, and lower
attempt cost does not establish a useful quality gain.

The task was [CLI issue 7517](https://github.com/cli/cli/issues/7517), adding gist
file removal. It was selected after environment qualification from the frozen
20-task Multi-SWE-bench cohort. This is one exposed development pilot, not a
random held-out result or an official leaderboard score. The other cohort tasks
were not replaced because of this outcome.

Both arms shared the same issue-only, small-model source discovery and verified
handoff. Tests and fixtures were read-only. The cheap arm used GPT-6 Luna-medium
for repair, with one fresh GPT-6.1 Sol-medium fallback available. The control
used Sol-medium for both repair and possible fallback. Neither needed fallback:
both passed all 3,153 original test identities, preserving the same two skips.

| Repair arm | Canonical result | Calls | Cost (microUSD) | Cache-neutral repair cost | Repair route (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Cheap-first | Build failed | 1 | 2,326 | 2,080 | 37,068 |
| Large-first control | Test failed | 1 | 32,149 | 27,220 | 33,209 |

The cheap implementation changed an existing short flag and used a different
internal option shape than the canonical tests expected. The control retained
that compatibility but sent only the deleted file in its update payload; the
canonical test expected the unchanged file to be repeated too.
[GitHub's documented API](https://docs.github.com/en/rest/gists/gists?apiVersion=2026-03-10#update-a-gist)
leaves omitted files unchanged and deletes a file when its value is null.
That makes the strict payload comparison a possible false negative for user
behavior. The internal option-field requirement similarly limits the oracle.
Both canonical failures remain recorded; no grading criteria were relaxed.

Shared discovery cost 2,109 microUSD and took 15,045 ms. Adding that setup once
to each workflow gives costs of 4,435 and 34,258 microUSD, and route times of
52,113 and 48,254 ms. Discovery usage was not captured, so cache-neutral figures
cover repair only. Costs are published-tariff client estimates, not invoice
reconciliation. A single fixed-order pair cannot establish stable latency.

## Verification and boundaries

The [frozen protocol](../benchmarks/fusion/discovered-repair-protocol.json)
limited the pair to four model calls, a 7,135,744-microUSD reservation bound and
an 8,000,000-microUSD stage cap. The actual two calls cost 34,475 microUSD
($0.034475), leaving $43.948997 in the campaign budget.

Original and canonical reference runs passed before inference. The final
profile mounted the complete materialized source read-only, kept temp files and
build caches outside it, and verified the source inventory afterward. Each run
used the same pinned Linux ARM64 image, Go 1.21.13, disabled vet, one isolated
2-CPU/2-GiB container, no network and a 300-second limit. These compatibility
choices differ from an official harness.

Each run received a private copy of a build cache produced only from original
public tests. Canonical and model-generated build artifacts were never shared
between arms. Both candidate artifacts were sealed before canonical grading.
The grader required all 3,158 reference test identities and 22 declared
regressions, with the same two skips. Counts include parent and nested subtests.

Eight native runs were reconciled: two initial qualification runs, two runs
qualifying the final read-only profile, two public verifications and two
canonical grades. Every container was removed and every call settled. The
[audited result](../benchmarks/fusion/discovered-repair-pilot.json) retains
artifact and receipt hashes; raw source, requests and test output stay private.

The next experiment needs a separately labelled behavioral check based on issue
text, existing CLI compatibility and the documented API. It should test the
resulting gist state rather than require one internal field name or exact PATCH
payload shape. Existing and canonical results must remain separate. New model
trials must not receive canonical-test feedback. No routing default or
[historical gate](fusion-candidate-source-qualification.md) changes follow from
this pilot.
