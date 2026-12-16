# Lower effort did not stabilize TOML repairs

The [complete TOML cascade](fusion-toml-cascade.md) produced three successful cheap repairs but had a latency penalty. This follow-up reuses all three failed initial drafts and compares one fresh low-effort Luna repair, one medium-effort Luna repair and one medium-effort Sol repair for each state. No initial draft is regenerated.

**The component gate failed.** Low effort passed 0/3 full grades, medium effort 1/3, and Sol 0/3. The three medium request contents match the earlier medium repair requests, whose original draws passed 3/3. The earlier success did not reproduce in this small follow-up; it should not be treated as stable repair performance.

Each arm receives the same original source, rejected edits and public feedback for its retained state. Luna arms differ only in reasoning effort. Order rotates across the three states. Every repair is retained, including compilation and test failures; there is no repair retry or fallback in this component experiment. All public selections finish before full grading.

The frozen component gate requires all nine outputs to pass. Low effort must use no more actual or normalized repair cost than medium, at most 80% of Sol repair cost, at most 80% of medium repair time and at most 110% of Sol repair time. Both total and median times are checked. This is one previously exposed task with three retained failure states, not three independent tasks.

| Repair arm | Full passes | New repair cost | Original-inclusive attributed cost | Total repair time | Median repair time |
| --- | ---: | ---: | ---: | ---: | ---: |
| low | 0/3 | $0.002789 | $0.006727 | 46.40 s | 15.64 s |
| medium | 1/3 | $0.003118 | $0.007056 | 61.27 s | 18.15 s |
| strong | 0/3 | $0.041846 | $0.045784 | 56.52 s | 18.01 s |

The timer starts before repair admission and includes credentials, generation, decoding and public verification. It excludes the old initial operation and the final full grade. Original-inclusive time is unavailable and is not reconstructed from model-only timings.

Original-inclusive cost adds each state's already-paid initial call to that state's repair. Those old calls are not charged again. Summing this attribution across all three arms repeats the initial costs three times; it is not new spending. The nine new repair calls cost $0.047753 and used 19 native checks, including one warmup. Prices use frozen tariffs and recorded usage rather than invoice reconciliation.

The [results and all decoded patches](fusion-toml-repair-effort-results.json) preserve the failed repairs and bind them to the prior drafts. Deterministic replay checked all nine generation receipts, all native receipts and the matching medium request contents without new calls. Public hashes identify private receipts but do not independently prove execution.

Lowering repair effort is not supported by this result. A different repair formulation may be worth testing: editing the current failed candidate directly, rather than reconstructing a complete replacement batch against the original source. That remains a hypothesis. No Worker, routing default or provider configuration changed; no production gain or generalization is established.

The [incremental-context follow-up](fusion-incremental-repair.md) tested editing the current candidate at fixed medium effort. It reduced repair time relative to original-format Luna in that run but lost a correct outcome and did not meet its development criterion.
