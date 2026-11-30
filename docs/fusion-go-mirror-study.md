# Native Go mirror compatibility study

All three policies failed the withheld regression, including strong-only.
Cheap retries repaired public failures, but every accepted draft silently
succeeded when a tracked remote branch had been deleted. A later generic
requirements review of every policy's draft left the same failure intact.
Neither experiment satisfies the correctness gate.

The [observations](fusion-go-mirror-study.json) retain all eight model calls,
usage, frozen tariffs, initial failures, inherited costs, timings and source
pins. Both experiments together cost $0.033315. This is one historical task;
the review follow-up is exposed development evidence. Production routing is
unchanged.

## Task and native qualification

The public [Crawlkit mirror change](https://github.com/openclaw/crawlkit/commit/82bf1826da3f4ef61a5f9df17a044cce0dc3ffe9)
preserves unpublished local branches during pulls, clones the requested remote
branch and supports caller-selected repository directory permissions. Its
complete additive author release note supplied the task narrative, with
before/after and instruction hashes. The commit-message summary alone omitted
the directory-permission requirement.

This is an API-extension stratum, separate from runtime-regression admission.
The original parent passed `TestEnsureRepoCommitDirty`. Adding the original new
test fixture produced only two compiler diagnostics for the declared missing
`Options.DirMode` field. The reference passed three public tests, one withheld
test and their four-test union. These are four top-level tests, not the full
project suite. No stubs or substitute tests were introduced.

Before inference, a deterministic hash assigned the deleted-tracked-branch
case to withheld grading; the other three changed tests were public. Models
received original numbered source, the author requirements and public tests.
The reference implementation and withheld test were excluded from requests.
A pinned Go 1.27.3 compiler built Linux binaries; tests ran in the existing
immutable, non-root, network-disabled Linux sandbox, not on the host.

## Initial comparison

Models were `openai/gpt-6-luna` and `openai/gpt-6.1-terra`, both with low reasoning
and at most 8,192 output tokens per call. Every policy had a three-call ceiling.
Cheap-only had three Luna slots; strong-only had three Terra slots; cascade had
two Luna slots followed by Terra. Each stopped on its first public pass. The
order was strong-only, cascade, cheap-only. Combined grading ran after all
three workflows finished.

| Policy | Calls | Combined tests | Model cost USD | Warm workflow seconds |
| --- | ---: | --- | ---: | ---: |
| strong | 1 | 3/4 | 0.014208 | 20.445 |
| cascade | 2 | 3/4 | 0.003043 | 20.488 |
| cheap | 2 | 3/4 | 0.002963 | 19.678 |

Strong-only passed public validation first try. Each cheap path initially
failed the directory-mode and unpublished-branch cases by trying to clone a
branch absent from an empty remote. One cheap repair fixed those public failures.
The cascade never called its strong fallback.

All final drafts failed `TestPullCurrentRejectsDeletedTrackedBranch`, returning
`nil` instead of an error when the tracked branch disappeared. This was an
actual silent-success defect, not merely different error wording. The
prespecified gate required correctness for both cascade and strong-only before
cost and latency could establish a gain, so it failed.

## Conditional requirements review

After observing the failure, a separate experiment reviewed every policy's
final public-passing draft. It reused the existing generic review instruction,
asking for all author requirements to be checked against the current source.
Each draft received one call from its last model: Terra for strong-only and
Luna for the other two. Neither withheld outcomes nor the reference patch were
sent. No policy was omitted based on its withheld result.

| Seed policy | Combined tests | New review cost USD | Total chain cost USD | Review workflow seconds |
| --- | --- | ---: | ---: | ---: |
| strong | 3/4 | 0.010752 | 0.024960 | 14.644 |
| cascade | 3/4 | 0.001151 | 0.004194 | 7.733 |
| cheap | 3/4 | 0.001198 | 0.004161 | 12.309 |

Every review passed public validation and still failed the same withheld test.
Generic review did not recover this regression. Initial calls cost $0.020214;
review calls added $0.013101. Each chain total includes its original draft and
failed attempts once. Review times exclude inherited work and are not complete
end-to-end policy timings.

## Limits and decision

The low price of a wrong result is not a routing gain. Public-test success and
a second generic model pass both missed an important error-handling case here.
Keep the negative result when assessing Fusion's verifier; do not promote this
policy on the strength of its cheaper calls or its public repair success.

The sample contains one task. The author release note did not explicitly
spell out deleted-tracked-branch handling, and the withheld original test is a
stricter acceptance constraint than the short narrative alone. That limits
what this experiment says about instruction following, while preserving the
observed compatibility failure. A verifier or requirement-coverage change
needs independent validation; repeatedly tuning this exposed task would not
supply that evidence. Costs are frozen usage estimates, not invoice settlement
or current provider prices.
