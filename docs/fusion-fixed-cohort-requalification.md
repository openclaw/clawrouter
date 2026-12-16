# Fixed-cohort requalification

This batch reruns three preselected CLI tasks with source, patch, runner and
regression-contract hashes fixed before execution. It measures environment
readiness, not repair quality or a Fusion gain.

| Task | Original passing identities | Reference passing identities | Required regressions | Original skips | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| cli__cli-1766 | 769 | 771 | 26 | 0 | Strictly qualified |
| cli__cli-7185 | 2713 | 2726 | 124 | 2 | Strictly qualified |
| cli__cli-495 | 97 | 98 | 2 | 0 | Strictly qualified |

The fixed 20-task cohort is unchanged. No failed task is replaced and the
remaining tasks retain their prior dispositions. Test counts include parent and
nested tests; they are not independent samples. The
[audited report](../benchmarks/fusion/fixed-cohort-requalification.json) includes
all 20 selected IDs, every executed phase, input hashes and output digests.

## What this corrects

CLI1766's earlier qualification was only a compatibility smoke: the first three
receipts lacked pre-execution runner and patch binding. This batch supplies new
bound evidence rather than relabeling those old receipts. CLI7185 and CLI495
had earlier event-qualified runs; their new runs check the current read-only
source and pinned toolchain profile.

Each task runs original source, canonical tests without a fix, canonical tests
with the reference fix, and the reference fix on unchanged original tests.
Regression identities come from a source-bound static contract prepared before
these runs. Qualification requires complete package coverage, passing reference
regressions, isolated negative failures and preservation of original passing
identities and exact skips. The two negative controls that fail compilation
are recorded as build failures, not fabricated failing test names.

## Execution and scope

The compatibility profile uses Go 1.21.13, disabled vet, an existing pinned
image, OpenSSH fixtures, network isolation, two CPUs and 2 GiB per container.
Source is read-only; temporary files and a fresh copy of the public-only build
cache remain writable. The batch runs one container at a time. All executed
containers and their temporary workspaces were removed; all materialized source
inventories were unchanged.

No model calls or new downloads were needed. Campaign accounting remains
356,131,462 microUSD used/reserved, including the unchanged 211,598 microUSD
unknown reservation; 43,868,538 microUSD remains.

Next are issue-only discovery, independently qualified public behavior checks,
and paired repairs on eligible tasks. The earlier
[public-contract development trials](fusion-public-contract-repair.md) retain
their original limitations. No default or deployment change follows.
