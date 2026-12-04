# Native Go API-extension study

All three policies implemented a small warnings-field extension correctly in
an initial trial and three rotated repeats. Across the repeats, cascade used
89.71% less usage-priced model cost and 14.52% less warm workflow
time than strong-only. Cheap-only also passed every trial and was faster overall.
No strong fallback or compiler repair ran. This supports cheap-first selection
on this task; it does not demonstrate added collaboration quality.

The [observations](fusion-go-api-extension-study.json) include every call's
usage, frozen tariffs, timings, qualification counts and protocol/result hashes.
There is one independent task, with repeated observations on the same exposed
source. Production routing remains unchanged.

## Task and qualification

The public [Crawlkit warnings extension](https://github.com/openclaw/crawlkit/commit/d4efff69f0aaca172abcc3505a492024f30a9a7f)
adds optional warnings to `IngestManifest` and `ArchiveSnapshot`, preserving JSON
compatibility and transport. The prompt used the author's commit narrative,
original numbered source and one original changed test. It did not include the
reference implementation or withheld test.

This is a separate API-extension stratum. The original parent passed an existing
baseline test. Applying the new test file to that parent failed compilation only
on eight diagnostics for the two declared missing fields. The reference passed
one public test and three withheld native test events: one top-level JSON test
and its two subtests. Their union passed four events across two top-level tests.
These are selected tests, not the complete repository suite. No field stubs or
replacement tests were introduced, and the ordinary runtime-regression admission
rule was not weakened.

The pinned Go 1.27.3 toolchain compiled Linux binaries. Repository tests ran in
the existing immutable non-root Linux sandbox without network access. Tests
did not run on the host. Runtime and compiler hashes are in the observations.

## Initial comparison

Each policy had the same three-call ceiling and stopped at the first public
pass. Cheap-only used Luna for all slots; strong-only used Terra; cascade used
two Luna slots then Terra. Both models used low reasoning and at most 8,192
output tokens per call. Compiler feedback and candidate repair were equally
available. Full grading followed completion of all three workflows. Initial
order was cascade, cheap-only, strong-only.

| Policy | Combined tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| cascade | 4/4 | 1 | 0.002702 | 6.223 |
| cheap | 4/4 | 1 | 0.002620 | 4.506 |
| strong | 4/4 | 1 | 0.026112 | 5.404 |

The initial cascade passed the development screen: 89.65% lower model cost and
15.15% more workflow time than strong-only. Cheap-only passed with lower cost
and time than cascade. All policies stopped after one call.

## Rotated repeats on the same task

The policy and fixture stayed fixed. Order rotated through cheap/strong/cascade,
strong/cascade/cheap, and cascade/cheap/strong. Combined grading was deferred
until all nine workflows finished.

| Round-policy | Combined tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| r1-cheap | 4/4 | 1 | 0.002741 | 6.172 |
| r1-strong | 4/4 | 1 | 0.026212 | 7.284 |
| r1-cascade | 4/4 | 1 | 0.002749 | 6.600 |
| r2-strong | 4/4 | 1 | 0.026152 | 7.404 |
| r2-cascade | 4/4 | 1 | 0.002637 | 4.141 |
| r2-cheap | 4/4 | 1 | 0.002670 | 4.055 |
| r3-cascade | 4/4 | 1 | 0.002689 | 6.216 |
| r3-cheap | 4/4 | 1 | 0.002641 | 3.931 |
| r3-strong | 4/4 | 1 | 0.026112 | 5.148 |

Each round passed the quality and cost gates. The pooled latency gate also
passed: cascade totaled 16.957 seconds versus
19.836 for strong-only. Round 3 alone took 20.75%
more time than strong-only, exceeding the 20% allowance; the prespecified repeat
screen used pooled latency, not a requirement that every round pass latency.
Cheap-only totaled 14.158 seconds and $0.008052,
versus cascade's $0.008075. No fallback or repair was exercised.

## Interpretation and cost

The initial trial cost $0.031434 and the repeats cost $0.094603: $0.126037
combined, counted once. Costs use recorded usage and frozen per-token tariffs,
rounded upward per call. They are not invoice reconciliation or current prices.
Workflow time includes generation and public validation, but excludes shared
warmup and later combined grading. Sequential trials do not isolate temporal
load effects; rotating order reduces one simple ordering confound.

The useful result is that the cheap model can handle this small API extension.
It does not prove that orchestration improves correctness over cheap-only, that
larger extensions are covered, or that the result transfers to unseen tasks.
The withheld tests were hidden from model calls, but repeated evaluation makes
this exposed development evidence. The broader production gate remains unmet.
