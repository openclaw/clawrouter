# Repair the current candidate instead of rebuilding its edits

The [repair-effort replication](fusion-toml-repair-effort.md) did not reproduce the earlier successful repairs. This experiment changes the repair representation while keeping model effort fixed at medium.

The three arms each receive one new call for each of the same three retained failed TOML drafts:

- Original: Luna sees the repository source plus the rejected edit batch and returns a complete replacement batch against the original files.
- Incremental: Luna sees the already-modified, failing candidate and returns edits against that current snapshot.
- Strong: Sol receives the same incremental representation as Luna.

The task, public tests and diagnostics remain the same. Incremental mode changes both the editable snapshot and its framing; the previous changes are already present, so the model is told to preserve them rather than restate them. Returned edits are applied only against the digest-bound snapshot supplied to that call. Every final file is verified with the same original tests and 150-case public contract.

Before inference, a zero-call mapping check translated three previously successful results into edits against their failed snapshots. It reproduced byte-identical final files and matched six existing native receipts. That established coordinate handling, not new model success.

Call order rotates across states. All nine public selections finish before full grading. This is one already-exposed task with three retained failure states, not three independent tasks or a complete new workflow. No initial model calls are regenerated.

## Predeclared development criterion

Incremental Luna must pass all three full grades and lose no paired quality comparison. Against incremental Sol, actual and normalized repair costs must be at most 80%, and both total and median repair time at most 110%. Against original-format Luna, it must either gain at least one full pass or, with tied quality, have no actual-cost, normalized-cost, total-time or median-time regression.

Control failures remain valid comparison outcomes. A separate all-controls-pass check is also reported. These new component criteria do not alter any earlier failed study gate or qualify production.

Incremental Luna passed 2/3 full grades, versus 3/3 for original-format Luna and 2/3 for incremental Sol. It used 21.4% less repair time than original-format Luna but lost one correct outcome. Its charged-cost estimate was 2.396x the original arm even though normalized cost was 13.7% lower. Recorded usage classified most original-arm input as cache reads and most incremental-arm input as cache writes, so the two cost bases must remain distinct.

The development criterion **did not pass**. The all-controls-pass check **did not pass**.

| Repair arm | Full passes | New model cost | Total repair operation | Median repair operation |
| --- | ---: | ---: | ---: | ---: |
| original | 3/3 | $0.003884 | 75.05 s | 25.95 s |
| incremental | 2/3 | $0.009308 | 58.95 s | 21.19 s |
| strong | 2/3 | $0.151968 | 35.82 s | 13.52 s |

| Incremental Luna versus | Actual cost ratio | Normalized cost ratio | Total time ratio | Median time ratio |
| --- | ---: | ---: | ---: | ---: |
| original | 2.396x | 0.863x | 0.786x | 0.817x |
| strong | 0.061x | 0.064x | 1.646x | 1.567x |

The timer starts before repair admission and includes credentials, generation, decoding and public verification. It excludes the retained initial operation and full grading; it is not an end-to-end workflow timer.

The nine new calls cost $0.165160 and used 19 native checks, including one warmup. The [results and generated patches](fusion-incremental-repair-results.json) include every outcome. Original-inclusive model costs add each already-paid initial call to its repair for attribution only; those calls are not charged again. No original-inclusive time is inferred.

Deterministic replay validates request baselines, applied files, all generation and native receipts, and the component metrics without new calls. Raw receipts remain private; public hashes identify them rather than independently proving execution. Routing defaults and the Worker are unchanged.
