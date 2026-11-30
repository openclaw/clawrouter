# Native Go quota-refresh study

All three policies passed the public test and failed the withheld quota-refresh
test. Cheap-only, strong-only and cascade each stopped after one model call.
This study found no correctness gain. The three calls cost $0.024393 under the
frozen usage-pricing schedule. Production routing remains unchanged.

The [observations](fusion-go-quota-study.json) include every call's usage,
cost, timing, qualification counts and immutable input/result hashes.

## Task and qualification

The [Gitcrawl quota-refresh change](https://github.com/openclaw/gitcrawl/commit/7fab961833229bf3ac932d849f0c165e5b93252e)
refreshes expired GitHub App REST quota before acquisition while preserving the
reserve. The prompt used the author's changelog requirement, original numbered
source and the public changed test. It excluded the reference implementation
and withheld test.

An earlier qualification attempt excluded this same task because its package
needed external imports. Requalification used an already cached, qualified
module bundle whose `go.mod` and `go.sum` matched exactly. No dependency or model
download was needed. This is a recovered task, not a fresh independent holdout.

The original deterministic partition remained unchanged. The reference passed
and the parent failed all three native checks: public (four events), withheld
(one event), and combined (five events). The public test contains three
subtests; the combined fixture has two top-level tests. Complete matching
parent/reference counts were required. Compilation alone was insufficient.

Go 1.27.3 compiled Linux binaries. Tests ran in the existing non-root,
network-disabled Linux sandbox, with a read-only dependency cache during
compilation. Binary repository assets survived JSON snapshots unchanged.

## Comparison

Both models used low reasoning and at most 8,192 output tokens. All policies had
three-call ceilings: three Luna slots for cheap-only, three Terra slots for
strong-only, and two Luna slots followed by Terra for cascade. Each stopped at
its first public pass. Order was cheap-only, strong-only, cascade. Combined
grading occurred only after every workflow completed.

| Policy | Combined tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| cheap-only | 4/5 | 1 | 0.002141 | 11.699 |
| strong-only | 4/5 | 1 | 0.020173 | 12.947 |
| cascade | 4/5 | 1 | 0.002079 | 9.178 |

All three missed `TestAppAcquisitionRefreshesCoreQuotaAfterRepositoryRead`.
The public pass ended each workflow before another model could repair the
omission. No strong fallback or compiler repair ran. Lower costs therefore do
not satisfy the correctness gate, and this does not demonstrate multi-model
collaboration.

Costs use each call's returned token usage and frozen tariffs, rounded upward
to whole microdollars. They are usage-priced estimates, not invoices. Warm
workflow time includes model calls, edit application and public verification;
it excludes shared warmup and deferred combined grading. The result does not
establish user-facing latency or performance across tasks.

## Original-test diagnostic

A separate zero-model-cost audit attempted all 159 original package test
functions. Its parent run exceeded the unchanged 30-second native timeout in
unrelated Octopool retry tests. Complete-count validation rejected it before
parent acceptance or candidate grading. It provides no full-suite result.

A subsequent, explicitly narrower audit ran the seven original test functions
in `app_acquisition_test.go`, unchanged and without the new oracle tests. Parent
and reference controls passed first. All three saved drafts also passed its 28
native events. This original acquisition test set does not detect the withheld
regression and is not a demonstrated replacement verifier.

## Limits and decision

This is one recovered development task, one draw per policy and no independent
population estimate. The original tests were selected after observing the
failure, so their diagnostic results are not prospective policy evidence.
Retain the failed results. Do not promote either the public-pass stopping rule
or this original-test set as proof of complete acquisition behavior. No
production configuration, model default, provider or budget policy changed.
