# Original context in a failing worker pool

A saved two-worker repair eventually passed all 410 checks at a selected-path
cost of $0.008652, versus $0.010529 for its saved fallback reconstruction:
17.8% less. The full recovery investigation cost $0.010888 including the seed.
This is retrospective development on one task, not a fresh policy benchmark.
Joint-first still passed for $0.003341 and remains the cheaper baseline.

## What changed

The initial pool assigned one file to each worker. Both workers registered both
commands' web flags, causing an initialization panic. Two responsibility-scoped
repairs removed the collision, but left five original tests failing: the PR-list
`label` flag had disappeared. All 12 new web-behavior tests already passed.

A repair with missing-flag feedback restored the flag with the wrong type. A
further type-feedback repair edited the wrong line and restored a startup panic.
Those failures remain in the comparison. No candidate passed merely because
compilation or the new behavior tests succeeded.

[Original worker context](https://github.com/openclaw/clawrouter/pull/2032)
lets candidate-based repairs retain the assigned file's frozen original source
windows. Original and candidate coordinates stay separate, and every proposed
edit is still admitted against the candidate. In a new draw using the same
saved candidate and missing-flag feedback, this repaired the declaration and
passed the complete suite. Adding original context to responsibility feedback
alone did not repair the missing flag.

## Retained comparisons

Each row names its own starting candidate. Prefix costs are attribution to that
branch; the shared seed was paid once. Only new calls count toward research
spend. Prices are usage-based gateway estimates, not provider invoices.

| New operation | Starting candidate | Calls | New cost | Outcome |
| --- | --- | ---: | ---: | --- |
| Responsibility repair | Original failed pool | 2 | $0.000955 | 405/410; missing label flag |
| Missing-flag repair, no original context | Responsibility repair | 1 | $0.000475 | 405/410; wrong flag type |
| Type-feedback follow-up | Wrong-type repair | 1 | $0.000372 | Startup panic; zero certified assertions |
| Responsibility repair with original context | Original failed pool | 2 | $0.001389 | 405/410; missing label flag |
| Missing-flag repair with original context | Responsibility repair | 1 | $0.000509 | 410/410 |

The selected successful path includes the original two calls ($0.007188), two
responsibility repairs ($0.000955), and the final flag repair ($0.000509): five
calls in three model stages. Its cache-neutral estimate is $0.007379 versus
$0.008830 for the reconstructed fallback, 16.4% less. The fallback uses three
calls in two stages. Latency was not measured.

All seven new research calls cost $0.003700. Including the shared seed, the
investigation spent $0.010888. Selecting a successful branch does not erase
the other calls or establish a net research-cost saving.

## Evidence and limits

The [machine-readable report](../../benchmarks/fusion/original-context-recovery-report.json)
contains every candidate patch, request hashes, branch costs and native counts.
All native candidate runs retired their temporary containers and source copies.
The final successful artifact passed the exact roster of 398 original tests
plus the 12-test [public probe](https://github.com/openclaw/clawrouter/blob/06e8c8d307e944d08bd28c9da029a2c54076780c/benchmarks/fusion/probes/cli-web-lists_test.go).

This continues the [initial comparison](https://github.com/openclaw/clawrouter/pull/2031)
on CLI issue 1228 at source revision
`4b87f5b18a22207fd0d66b7fb1d68576d5f4697d`. The upstream test patch requires
unspecified private helpers, so this is custom public-behavior acceptance,
not a SWE-bench score. Response draws were not coupled; neither causality nor
generalization is established. Original context remains opt-in.
