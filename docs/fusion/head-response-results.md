# Prospective HEAD response repair

Both policies pass the public probe and all 4,315 original tests, but fail the
same canonical `Test_apiRun_HEAD` assertion. **This pair is not a qualified gain.**
No fallback or extra repair was triggered because both public checks passed.

| Policy | Calls | Observed workflow | Fully cache-neutral workflow | Worker/public check |
| --- | ---: | ---: | ---: | ---: |
| Luna-low | 1 | $0.001823 | $0.003174 | 9.689 s |
| Sol-low | 1 | $0.013319 | $0.012535 | 9.581 s |

The cheap policy costs 86.3% less observed and 74.7% less cache-neutral, but
cost savings do not override the failed acceptance gate. Both candidates return
no error for HEAD404. The canonical regression requires an error; the original
issue asks for exit zero. This requirement mismatch remains visible rather than
being repaired after observing the benchmark.

The [machine-readable report](../../benchmarks/fusion/head-response-report.json)
includes candidate seals, full-grading receipts and complete workflow costs.

This is the first case from a four-case prospective CLI follow-up. The selection
rule hashes a fixed seed with each instance ID, excludes the original 20-case
cohort and takes the first four entries. No patch, test content or trial outcome
was used to select or replace a case. These tasks are new to this manifest;
that does not establish that model training excluded the public repository.

The case is [CLI issue 9927](https://github.com/cli/cli/issues/9927): a HEAD request
for a missing release incorrectly reports an empty-body JSON parsing error.
Both policies receive the original issue, the same declared public requirements,
the discovered `api.go` window and a read-only `api_test.go` window. The control
uses Sol-low; the cheap policy uses Luna-low. Each may correct once and then use
a fresh Sol-medium fallback. The control runs first. Both use line-range edits
with line-boundary preservation.

## Probe and qualification

The [public probe](../../benchmarks/fusion/probes/cli-head-response_test.go)
checks HEAD success and failure responses with empty bodies but nonzero
advertised content lengths, plus successful GET output and ordinary GET error
reporting. The issue asks for exit zero on HEAD404; this probe permits either
success or the existing SilentError convention, while rejecting a JSON parser
error. It does not establish exit-zero behavior for HEAD404.

The untouched source passes 4,315 tests with five unchanged skips. The canonical
reference passes 4,316, including the added HEAD regression. The public negative
fails only the missing-HEAD case and its parent; the reference passes all four
cases. The API package's existing Windows-only skip is preserved exactly.
Source, row, patches, public contract and runtime are hash-bound. Native runs use
Go 1.23.5 on Linux ARM64 with offline, read-only source and a reused original
build cache. Model inputs contain neither the reference patch nor canonical
tests. Candidate files are sealed before their full-suite grading.

## Cost scope

The same seven-call Luna discovery is charged once to each standalone workflow:
$0.001068 observed and $0.002531 after neutralizing all cache reads and writes.
Repair and fallback usage are repriced from the same pinned catalog. These are
gateway client estimates, not invoices. Local verification compute is unpriced;
discovery and later full grading are excluded from worker/public-check timings.
See [cost accounting](cost-accounting.md).

A single case cannot establish a general success rate or a default routing
policy. The original cohort's failures and the other three selected cases stay
in the study rather than being replaced by easier work.
