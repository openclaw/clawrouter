# Visibility repair recovery

Recovery works: the saved Luna candidate reached the public gate with one new
correction call. Both workflows then pass the public probe and all 4,095
original tests, with 11 original skips preserved. Both fail the same canonical
requirements. **The strict acceptance gate is not met.**

| Workflow | New repair calls | Prior repair calls | Observed workflow cost | Fully cache-neutral cost |
| --- | ---: | ---: | ---: | ---: |
| Resumed Luna-low | 1 | 1 | $0.004048 | $0.005326 |
| Fresh Sol-low | 1 | 0 | $0.023187 | $0.021169 |

These complete costs include discovery and the retained failed Luna draft. The
cheap workflow costs 82.5% less observed and 74.8% less cache-neutral. These
savings describe this development case; they do not override failed canonical
acceptance or establish production performance. The two new calls cost
$0.023113 in total. No fallback was needed.

The [machine-readable report](../../benchmarks/fusion/visibility-recovery-report.json)
contains cost attribution, failure identities, candidate seals and all four
full-grading receipts.

This development study resumes the exact failed Luna candidate from the
[prospective CLI cohort](prospective-cli-results.md). That prospective draw
remains recorded as interrupted. No new initial Luna draft was requested.

The new [resume API](discovery-context.md#resuming-an-initial-candidate) verifies
the saved candidate first, then permits its configured correction and a fresh
fallback from the original source. The recovered workflow and fresh Sol-low
control use the same original issue, discovered source scope, read-only windows,
public requirements and one-correction policy. The cheap continuation runs first.

## Inputs and checks

The task is [CLI issue 9807](https://github.com/cli/cli/issues/9807), at source
commit `14d339d9ba87e87f34b7a25f00200a2062f87039`. The public requirements ask for
explicit confirmation when changing repository visibility non-interactively.
The [eight-case probe](../../benchmarks/fusion/probes/cli-visibility-confirmation_test.go)
runs the real command against an in-process HTTP fixture. It checks public,
private and internal visibility, explicit false, and an unrelated description
edit. Unexpected requests fail the probe; no real repository is modified.

The original source has 4,095 passing tests and 11 skips. The reference has
4,103 passing tests and preserves the original suite. Probe qualification rejects
the original implementation and accepts the reference. Native checks use Go
1.23.5 on Linux ARM64, offline with read-only source and a reused build cache.
The reference patch and canonical tests are not supplied to either model.

Canonical tests require a specific error string that the original issue did not
specify; three leaf cases fail for each candidate on that wording. Two more
leaf cases require star/watcher counts in the interactive warning, which both
candidates leave unchanged. Parent test failures bring each canonical failure
list to seven identities. These failures remain in the report. No canonical
requirements were added to model prompts; the primary gain gate requires all
three checks.

## Cost scope and limitations

The cheap workflow includes its original $0.001180 failed call exactly once,
plus the new correction/fallback calls. Each standalone workflow is charged the
same prior discovery: $0.001471 observed or $0.003199 fully cache-neutral. All
repair and discovery usage is repriced from pinned catalogs with unchanged
Luna/Sol pricing. These are gateway client estimates, not invoices. Local
verification compute is unpriced.

The complete cheap-workflow latency is unknown because its interrupted initial
call lacks a complete timing receipt. Reported continuation time excludes that
call and discovery. This is one development recovery, not a new held-out trial,
production qualification or a general success-rate estimate.
