# CI contract repair recovery

A saved cheap-model patch needed one correction after review found a missed
filename boundary. The corrected patch and the saved strong-model control pass
all 11 original module tests, all 14 canonical module tests and the expanded
12-case public probe. Including the failed initial draft, the cheap workflow
costs **86.6% less** observed and **86.6% less** with cache effects removed.

This is a review-directed recovery of one retrospective component task. It does
not establish a prospective success rate, stronger reasoning, or production
routing quality. No default routing changed.

| Workflow | Model calls | Observed estimated cost | Cache-neutral cost |
| --- | ---: | ---: | ---: |
| Luna-low draft plus Luna-low correction | 2 | $0.001285 | $0.001062 |
| Saved Sol-low control | 1 | $0.009611 | $0.007898 |

All three calls together cost $0.010896. No new strong-model call or fallback was
needed during recovery. These are client estimates from pinned prices, not
invoices. Manual source selection, review and native verification compute are
unpriced. The complete cheap-workflow latency is unknown across the interruption;
the measured initial and recovery segments are recorded separately. There is no
latency-improvement claim.

The [machine-readable report](../../benchmarks/fusion/ci-contract-recovery-report.json)
contains usage, prices, source identities, candidate hashes and grading receipts.
The [public probe](../../benchmarks/fusion/probes/ci-contract-boundaries.test.mjs),
[initial cheap patch](../../benchmarks/fusion/patches/ci-contract-initial-cheap.patch),
[recovered patch](../../benchmarks/fusion/patches/ci-contract-recovered.patch) and
[strong control patch](../../benchmarks/fusion/patches/ci-contract-strong.patch)
are included for reproduction. The initial cheap patch is retained as a failed
artifact, not a recommended fix.

## Task and failure retained

The task comes from [PR #1142](https://github.com/openclaw/clawrouter/pull/1142).
Its author asks CI selection to include portable provider-contract source and
TypeScript build configuration while excluding package documentation. The task
brief uses that public narrative and the original source; the reference code and
canonical test changes were withheld from the models. Both routes used the same
one-file scope, original tests and public requirements, with one correction and
one fresh fallback available.

The first Luna patch and Sol control each passed the initial eight-case public
probe and canonical tests in one call. Review then found that Luna used `.` to
match a filename. JavaScript regular expressions without the dot-all flag miss
line terminators; Git permits them in filenames. The original selector explicitly
uses NUL-delimited paths. The initial gain claim was withdrawn and that result
was retained.

Recovery added LF, CR, line-separator and paragraph-separator basename cases.
The saved Luna candidate failed all four; the saved Sol control passed them.
The source-bound resume path reused the exact Luna artifact, made one correction
call and regraded the result. It did not generate a fresh draft or reveal the
strong patch. The expanded probe contains 12 cases; running it with the original
module suite produces 23 passing tests for both final artifacts.

## Reproduction and scope

Use a disposable checkout at
`c9c8e41d6ebf05bc9e96d9477c3188dbc08fa053`, Node 24.22.1 and Git. Apply one
of the included patches, copy the public probe to
`test/fusion-public.test.mjs`, then run:

```sh
node --test test/openclaw-contract-changes.test.mjs test/fusion-public.test.mjs
```

For canonical grading, use the test file from
`741e18c16200c57c009ac402f58053a77294f5b9` with the candidate script and run
that test file alone. The original suite and canonical suite are graded
separately. Native runs used Linux ARM64, read-only source, no network and an
isolated temporary directory for the synthetic Git repositories.

This is the first evaluated case from two preselected local classifier fixes.
The [second case](native-input-results.md) is now reported separately. The evidence covers this module and its
synthetic merge behavior, not the whole repository or hosted CI execution.
