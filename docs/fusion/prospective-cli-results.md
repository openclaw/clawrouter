# Prospective CLI follow-up

The frozen four-case follow-up produced **no qualified gain**: one completed pair
failed canonical acceptance, one stopped on a verifier defect, and two failed
untouched-source qualification. All four cases remain in the cohort. Total new
model usage was 19 calls, estimated at $0.016725; local verification compute is
unpriced.

| Case | Outcome | New calls | Estimated model cost |
| --- | --- | ---: | ---: |
| HEAD response (CLI 10388) | Both candidates fail canonical HEAD404 assertion | 9 | $0.014074 |
| Visibility confirmation (CLI 9845) | Verifier stopped after a syntax-error candidate | 10 | $0.002651 |
| Local upstream sync (CLI 8229) | Original tests fail before inference | 0 | $0 |
| Missing PR body (CLI 5671) | Original tests fail before inference | 0 | $0 |

The [machine-readable report](../../benchmarks/fusion/prospective-cli-report.json)
contains the frozen selection rule, baseline counts, failure identities and
receipt hashes. These are new cases in the local manifests, not proof of absence
from model training.

## What the completed pair shows

Both HEAD candidates pass 4,315 original tests and the public probe. Both return
no error for HEAD404, matching the original issue's request for exit zero; the
canonical regression expects an error. Luna costs 74.7% less after fully
neutralizing discovery and repair caching, but neither candidate passes the
acceptance gate. See the [HEAD report](head-response-results.md).

## What the interrupted case found

Visibility confirmation qualified with 4,095 original passes, 4,103 reference
passes and eight public cases. Nine discovery calls cost $0.001471. The first
Luna repair cost $0.001180 and produced a syntax error. Go wrapped its compiler
failure in a JSON output event; the parser missed that marker, so the workflow
stopped before its allowed correction. The Sol control never ran.

[PR #1901](https://github.com/openclaw/clawrouter/pull/1901) adds recognition of
that exact format, with matching-package, terminal-failure and no-executed-tests
guards. The interrupted draw and cost are retained; it was not redrawn. This
case supplies a tooling regression, not a comparative efficiency result.

## Why two cases stopped before model work

The local-sync snapshot fails stale relative-date assertions in cache/run lists
and a runtime-sensitive control-character assertion. The missing-body snapshot
fails search-display assertions comparing an old fixed timestamp with today's
clock. No assertions or host clocks were changed to qualify them.

The next cohort must retain these outcomes and use fresh predeclared cases.
Default routing remains unchanged. One completed pair, one interruption and two
baseline rejections do not establish a general success rate or savings rate.
