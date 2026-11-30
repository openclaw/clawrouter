# Native Go mirror compatibility study

All three policies failed the withheld regression, including strong-only.
Cheap retries repaired public failures, but every accepted draft silently
succeeded when a tracked remote branch had been deleted. A later generic
requirements review of every policy's draft left the same failure intact.
Neither experiment satisfies the correctness gate.

The [observations](fusion-go-mirror-study.json) retain all 27 model calls,
usage, frozen tariffs, initial failures, inherited costs, timings and source
pins. The comparison and all follow-ups together cost $0.194613. This is one historical task;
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

## Additional verifier diagnostics

Giving the reviewer the original implementation alongside the current draft
also failed to recover any of the three saved policies. This used one new
same-model review per seed, with the same author request and no withheld
feedback; it added $0.018812. It is another exposed conditional probe, not
three new tasks or an end-to-end policy comparison.

An offline audit then ran all 11 unchanged original package tests against the
parent, reference and all nine saved drafts from the initial and two review
experiments. All passed. Identical contents were tested once: ten unique
versions including the two controls. Thus simply running more of the existing
test suite did not catch the missing compatibility behavior either.

Finally, a fixed four-cell experiment compared small and strong test writers
with original-only or original-plus-patch context. Every cell got one call,
low reasoning and the same output cap. Each entire generated test group had
to pass both the original and reference implementations before it could
assess saved drafts. No reference code, withheld tests or withheld failure
feedback entered the test-writer prompts. The patch context was the initial
cheap policy's accepted source, selected by policy identity.

| Context | Test writer | Generated tests | Both controls pass | Saved bad drafts rejected | New model cost USD |
| --- | --- | ---: | --- | --- | ---: |
| Original only | Luna | 2 | Yes | 0/9 | 0.001421 |
| Original only | Terra | 2 | Yes | 0/9 | 0.014755 |
| Original and patch | Luna | 1 | No | Not evaluated | 0.001804 |
| Original and patch | Terra | 2 | Yes | 0/9 | 0.018397 |

The rejected Luna test expected an absent unpublished branch to error, which
contradicted the intended reference behavior. It was not repaired or replaced
to obtain an admissible result. The other groups were valid but missed every
known-bad draft. Generated checks therefore added no demonstrated fault
detection in this four-call, single-task probe. The strong controls received
exactly the corresponding Luna request apart from model identifiers; new
stochastic draws and the exposed task prevent a causal or population claim.

All generator calls cost $0.036377. Together with the initial comparison,
generic review and original-source review, the 15 calls cost $0.088504. The
original-suite audit made no model calls. These unsuccessful verifier probes
remain recorded; none changes production defaults.

## Matched control-flow reviews

A further twelve-call comparison used the same saved initial cheap draft in
all cells. It crossed Luna and Terra with generic original-aware review or an
explicit path-by-path check of success returns, errors and early exits. Three
fixed rotated draws gave each cell three one-call reviews. Original source,
current draft, author request, public tests and output limits were identical;
only the added review instruction differed within each model pair. No withheld
feedback or reference implementation entered the prompts. Full grading began
after all twelve calls completed.

| Reviewer | Review instruction | Public passes | Full passes | New model cost USD |
| --- | --- | ---: | ---: | ---: |
| Luna | Generic requirements | 3/3 | 0/3 | 0.004742 |
| Luna | Control flow | 3/3 | 0/3 | 0.004828 |
| Terra | Generic requirements | 3/3 | 0/3 | 0.048485 |
| Terra | Control flow | 3/3 | 0/3 | 0.048054 |

Every draft still returned success when its tracked remote branch had been
deleted. The control-flow instruction added no observed recovery for either
model. Repeated draws on this selected failure do not add independent tasks or
establish a general failure rate. This result does not justify more retries
with the same instruction.

The Go inspector had changed since the original study. Before any new paid
call, a zero-model requalification preserved the fixture bytes and checked the
original parent behavior, the declared missing-API rejection, and the reference
public, hidden and full passes at their original counts. The initial comparison
protocol was retained unexecuted; its replacement pins the current inspector.
The original compiler and container image were reused. No new model download,
data download or compute allocation was made.

The twelve new calls cost **$0.106109**. The saved seed's $0.002963 cost is
included in each conditional workflow total in the JSON, but was not charged
again to campaign spending. Cumulative campaign spend is **$338.219694 of
$400**, leaving **$61.780306**, with zero outstanding reservations. The
$1.928778 reservation was a maximum, not the charge. Figures use the frozen
usage tariffs; they are not invoice reconciliation.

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
