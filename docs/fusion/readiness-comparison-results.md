# Two-file readiness comparison

Neither workflow qualified. Two cheap workers plus one targeted correction
passed the public checks but failed 9 of 22 canonical tests. The single-call
joint strong control failed syntax checking. This is a retained negative
result, not an efficiency or correctness gain.

| Workflow | Paid calls | Observed estimated cost | Cache-neutral cost | Result |
| --- | ---: | ---: | ---: | --- |
| Luna-low workers plus one correction | 3 | $0.002980 | $0.002526 | Public pass; 9 canonical failures |
| Joint Sol-low control | 1 | $0.022734 | $0.019582 | Syntax failure; generated-artifact tests not run |

All four calls cost $0.025714. These are client estimates from pinned prices,
not invoices. Local verification, source selection and review are unpriced.
The lower spend is not evidence of cheaper equivalent outcomes.

## Task and protocol

The task is [PR #224](https://github.com/openclaw/clawrouter/pull/224): give
readiness requests and body reads an owned deadline, reuse the shared loop in
the self-host CLI, and preserve that CLI's existing timeout, retry, redirect
and assertion behavior. Two source files are editable.

This is the first of three preselected local component tasks. Selection used
commit metadata before outcomes. The source and complete original test module
were frozen, and the public probe was written before reference changes were
read. Reference tests remained withheld from model inputs.

Both arms received the same original source, read-only context and public
requirements. The cheap arm used one worker per editable file, one bounded
repair round, and an available fresh joint fallback. The control used one
joint strong-model call with no correction. These are different workflow
policies, not equal-attempt model-quality samples.

The joint control reused the existing fallback execution path: first it
resumed the unchanged source and verified its known rejection without a model
call, then issued exactly one joint fallback call. That setup verification
took 3.477 seconds and is separate from inference. No latency-equivalence
claim is made.

## Retained failures

Both initial generated artifacts introduced a duplicate `waitForHealth`
binding in the CLI. Syntax checking covers every editable file, including the
CLI not executed by the initial public tests. The cheap workflow repaired the
CLI through one additional call. Its final artifact passed all five original
tests and all three public cases, eight tests combined.

The cheap artifact then failed nine canonical tests. Four stop first on exact
diagnostic-wording expectations; later assertions in those tests were not
reached, so equivalent behavior is not established. The remaining five expose
missing cancellation, three CLI timeouts, and changed invalid-JSON retry and
diagnostic behavior. The canonical suite and failure accounting are unchanged.

The strong control received no correction under this protocol. Its generated
artifact failed syntax checking, so original/public runtime and canonical tests
were not run on it. The original-source setup check is not a successful test
of the generated artifact.

## Reproduction and scope

The [machine-readable report](../../benchmarks/fusion/readiness-comparison-report.json),
[initial cheap patch](../../benchmarks/fusion/patches/readiness-initial-cheap.patch),
[corrected cheap patch](../../benchmarks/fusion/patches/readiness-cheap.patch),
[failed strong source](../../benchmarks/fusion/candidates/readiness-strong.json) and
[public probe](../../benchmarks/fusion/probes/readiness-deadline.test.mjs) accompany this report. Use a disposable
checkout at `f7e73cfc0ebc93e24f5357e0ff0a74684488e147`, Node 24.22.1 and Linux
ARM64. Apply a cheap patch, or restore the strong artifact’s `files` contents exactly
from its JSON without normalizing line endings, then check both editable files:

```sh
node --check scripts/smoke-readiness.mjs
node --check scripts/smoke-self-host.mjs
```

For an artifact that passes syntax checks, copy the public probe to
`test/fusion-public.test.mjs` and run:

```sh
node --test test/smoke-readiness.test.mjs test/fusion-public.test.mjs
```

For canonical grading, use both `test/smoke-readiness.test.mjs` and
`test/smoke-readiness-liveness.test.mjs` from
`2f768b87cec190e210c730a2fbaac1d0637d1280` with the candidate source. The
original and canonical suites are separate checks. Qualification used an
offline, read-only five-file source closure, not the whole repository or a
live deployment. All source, candidate and result hashes are recorded.

This case is development evidence for improving verification coverage and
repair policy. It does not qualify default routing or establish general gains.
