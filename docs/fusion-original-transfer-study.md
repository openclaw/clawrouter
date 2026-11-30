# Original-cohort review transfer

The unchanged [targeted-review policy](fusion-partial-revision-study.md) passed
both retained fixtures from the original peer cohort. Tiny-only, initial strong,
and the full strong workflow also passed both. Extra review bought no observed
quality, so this run fails the requirement to improve on tiny-only.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 2/2 | $0.003512 | $0.002990 | 23.607 s |
| strong before review | 2/2 | $0.034179 | $0.028963 | 30.654 s |
| full strong workflow | 2/2 | $0.096085 | $0.079767 | 78.989 s |
| targeted fusion | 2/2 | $0.036702 | $0.030709 | 55.372 s |

The tasks cover PR-head consistency during file hydration and contacts pagination
limits. Both previously exposed, qualified fixtures were included once, with no
replacement or resplitting. An inspector revision mismatch stopped the initial
freeze before any model call. Requalification with the current cached toolchain
produced eight valid stages: each parent failed and each reference passed both
its public and full suite, with matching test identities. No downloads or new
compute resources were needed.

Each fusion draft used one direct strong review/edit call. Neither needed the
unchanged-path follow-up or initial-null fallback. Tiny-only and initial strong
both dominate fusion on these two observations: equal correctness, lower cost,
and less time. Together with the [four-task transfer](fusion-partial-review-transfer-study.md),
these results identify six cached tasks where extra review bought no quality.
They do not invalidate the separate three-task development gain, but they do
not support enabling this policy by default.

All six primary and two initial strong candidates were fixed before full grading.
Ten unique calls cost $0.132787. Shared tiny and initial strong calls were billed
once; every policy includes its full attempt chain. Normalized cost removes
cache discounts. Workflow time includes generation and public verification,
excluding warmup and final full grading.

Offline replay matched four policies and six review/edit stages. Pinned local
`autoresearch-swarm` ledger validation reconciled all charges with zero reserved
or uncertain balance. Its receipt validator accepted eight complete projections
and rejected 40 corrupted variants. These are local validators, not authenticated
remote scheduling or automatic promotion.

The [data](fusion-original-transfer-study.json) includes every redacted row,
acceptance gate, and provenance hash. This two-task smoke test is not unseen-task
qualification; the original production gate remains unmet.
