# Native-input selector comparison

The cheap-first workflow passed all 17 original module tests, all 48 canonical
tests and the 42-case public probe after one automatic correction. The strong
control passed in one call. Including both cheap calls, observed estimated cost
was **89.3% lower**; cache-neutral cost was **89.4% lower**.

| Workflow | Calls | Observed estimated cost | Cache-neutral cost | Measured active time |
| --- | ---: | ---: | ---: | ---: |
| Luna-low with one correction | 2 | $0.001641 | $0.001377 | 11.368 s |
| Sol-low | 1 | $0.015371 | $0.013026 | 16.734 s |

These are observations from one retrospective component comparison. They do
not establish general speed, accuracy or production-routing quality. The case
shares its classifier module with the [earlier recovery study](ci-contract-recovery-results.md), so these are not
independent task families. No fallback or default-routing change was needed.

The initial cheap edit batch contained an invalid regular-expression literal.
The native verifier rejected module loading; one correction from the same
small model then passed. Both calls are included in its cost. No fresh draw or
manual edit was substituted.

The task is [PR #1252](https://github.com/openclaw/clawrouter/pull/1252): changes to 31 native-consumer inputs must trigger the
existing CI matrix. A source-only audit identified the declared compiler,
validation, helper and runtime-configuration inputs. Public cases also check
future validation files, line-terminator basenames and exclusions. Canonical
changes were withheld from both models. The 17 original tests plus 42 public
cases produce 59 passing tests for both final artifacts.

Three additional transitive inputs found by the audit remain explicitly
unscored follow-ups. This measures the declared change, not complete dependency
discovery or execution of the full native CI matrix.

All three model calls cost $0.017012. Prices are pinned client estimates, not
invoices; source selection, review and local verification compute are unpriced.
The cheaper and stronger routes used the same source, prompt, public cases,
low reasoning effort, output cap and correction/fallback limits.

## Reproduction

The [machine-readable report](../../benchmarks/fusion/native-input-report.json)
includes per-call usage, candidate hashes and grading receipt hashes. The
[initial cheap patch](../../benchmarks/fusion/patches/native-input-initial-cheap.patch)
is a retained failure; the [corrected cheap patch](../../benchmarks/fusion/patches/native-input-cheap.patch)
and [strong patch](../../benchmarks/fusion/patches/native-input-strong.patch)
are the final candidates. The [public probe](../../benchmarks/fusion/probes/native-inputs.test.mjs)
contains all 42 public cases.

Use a disposable checkout at
`2f2e3494966d2be7b99c91e3d10b67daa215e731`, Node 24.22.1 and Git. Apply
one patch and copy the public probe to `test/fusion-public.test.mjs`, then run:

```sh
node --test test/openclaw-contract-changes.test.mjs test/fusion-public.test.mjs
```

For canonical grading, replace the test file with its version at
`d7c0556b1dde8ef209ef52db5688338764019529` and run that test alone. The
original and canonical suites are separate checks. Native qualification used
Linux ARM64, read-only source, no network and isolated temporary Git fixtures.

The additional unscored dependencies are `scripts/worker-test-failure-reporter.mjs`,
`scripts/search-semantics-fixture.mjs` and `scripts/realtime-diagnostics.mjs`.
The Bifrost local-socket helpers and edge-proof configuration remain excluded
under the source task policy. This study does not change that policy.
