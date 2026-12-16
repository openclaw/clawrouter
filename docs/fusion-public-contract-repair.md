# Public-contract repair trials

The public acceptance gate passed both arms in both development trials. The
first trial cost more on the cheap-first arm because an anchor rejection sent
it straight to the large fallback. The second trial's predeclared public-cost
criterion **passed**. Canonical outcomes remain separate in the table.

| Trial | Repair arm | Public contracts | Canonical | Calls | Cost (microUSD) | Cache-neutral repair cost | Route (ms) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| v658 | Cheap-first | Pass | Fail | 2 | 38,473 | 33,300 | 94,109 |
| v658 | Large-first repair | Pass | Fail | 1 | 31,374 | 26,428 | 44,690 |
| v659 | Cheap-first | Pass | Fail | 1 | 956 | 1,846 | 46,525 |
| v659 | Large-first repair | Pass | Fail | 1 | 9,656 | 28,448 | 47,354 |

This is one previously exposed CLI task, not a held-out performance estimate.
Both arms share the same cheap-model discovery context. “Large-first” describes
the repair models, not an entirely large-model workflow.

## What changed

[The public-contract gate](fusion-public-contracts.md) combines all 3,153
original test identities and their two fixed skips with three additional
checks: existing flags keep their meanings, deleting a named file preserves
the other files, and a missing filename fails without mutation. The negative
original implementation fails feature availability; the reference passes all
three. Source, probe and runner hashes are fixed before inference.

Both trials use fresh drafts, identical medium-effort model assignments and
one shared localized-repair allowance followed by one fresh large fallback.
v658 enables compiler/test correction. v659 also enables correction of a
complete but rejected edit response, using original source coordinates.
The maximum remained six model calls and 9,540,608 microUSD per trial.

In v658 the cheap draft failed anchor admission; its large fallback passed the
public checks. In v659 neither arm needed correction or fallback. Therefore
the fresh cost result does **not** establish that admission repair caused the
improvement. The bounded correction path is covered by a separate mock
integration test; it was not exercised by v659's live calls.

## Interpretation and limits

The public-cost criterion was fixed before each trial: both arms must pass
public acceptance and the cheap arm must save at least 50% in both actual and
cache-neutral repair cost. v658 failed. v659 passed.
Latency was reported, not used to redefine this criterion. One fixed-order pair
cannot establish a stable latency effect or a causal policy improvement.

Shared discovery adds 2,109 microUSD and 15,045 ms to each workflow. The
[audited results](../benchmarks/fusion/public-contract-repair.json) retain both
repair-only and discovery-inclusive totals. Neutral figures cover repair only;
discovery token details were unavailable. Costs are published-tariff client
estimates, not invoice reconciliation.

These checks are a legacy-method payload simulator, not full live API
validation. The historical original and reference clients use POST where the
[current API documents PATCH](https://docs.github.com/en/rest/gists/gists?apiVersion=2026-03-10#update-a-gist).
That pre-existing mismatch remains explicitly outside the three feature checks.
Canonical results retain their original meanings and were never sent to a model.
The earlier [negative pilot and oracle caveats](fusion-discovered-repair-pilot.md)
remain unchanged.

Each candidate used a fresh copy of the original-public-only build cache and
read-only materialized source in the same pinned, network-isolated 2-CPU/2-GiB
container profile. Both artifacts were sealed before canonical grading. All
attempts settled and all 14 native containers/work directories were removed.

The two trials used 80,459 microUSD in new model calls;
$43.868538 remains in the campaign budget.
No routing default changes follow. The next evaluation must use the remaining
preselected qualified tasks rather than keep tuning this example.
