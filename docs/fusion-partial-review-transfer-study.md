# Targeted review transfer smoke

The unchanged [targeted-review policy](fusion-partial-revision-study.md) passed
4/4 other cached tasks. Tiny-only, initial strong, and the full strong workflow
also passed 4/4. The transfer preserved correctness but failed the requirement
to improve on tiny-only: extra review bought no observed quality here.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| tiny | 4/4 | $0.008469 | $0.007030 | 32.329 s |
| strong before review | 4/4 | $0.059197 | $0.048771 | 32.326 s |
| full strong workflow | 4/4 | $0.179986 | $0.147893 | 103.890 s |
| targeted fusion | 4/4 | $0.067548 | $0.055273 | 59.450 s |

These were fresh generations for contact identity, empty contact pages, large
numeric IDs, and non-advancing pagination. All four tasks from the two specified
cached cohorts were included once, without replacement or a new split. They
were already exposed development tasks, so this is a transfer smoke test, not
unseen-task qualification. No new source or runtime downloads were needed.

Every fusion draft used one direct strong review/edit call. None needed the
unchanged-path follow-up or initial-null fallback. The faster strong baseline
also dominates fusion on this small transfer: equal observed correctness with
lower cost and less time. The earlier six-trial gain remains a separate result;
pooling these different task mixes would obscure where extra review helped.

All 12 primary and four initial strong candidates were fixed before full
grading. The run made 21 unique calls costing $0.247534. Shared tiny and initial
strong calls were billed once; each policy includes its full attempt chain.
Normalized cost removes cache discounts. Workflow time includes generation and
public verification, excluding warmup and final full grading.

Offline replay matched eight policies and 12 review/edit stages. Pinned local
`autoresearch-swarm` ledger validation reconciled all charges with zero reserved
or uncertain balance. Schema checks validated 16 complete receipt projections
and rejected 80 corrupted variants. These are local validators, not authenticated
remote scheduling or automatic promotion.

The [data](fusion-partial-review-transfer-study.json) contains every redacted
row, acceptance gate, and provenance hash. The caller-side helper is an opt-in
mechanism, not an automatic routing recommendation or a production-qualified
policy.
