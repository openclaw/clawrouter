# Web-list repair: joint, scoped and mixed models

One joint Luna draft passed all 410 checks. Neither the two-Luna-worker draft nor
either Mistral-containing draft passed. This is one fixed comparison on one
public task; it establishes no general model ranking or multi-model advantage.

| Arm | Calls | Estimated cost | Result |
| --- | ---: | ---: | --- |
| Joint Luna | 1 | $0.003341 | 410 checks passed |
| Scoped Luna | 2 | $0.007188 | Startup panic: duplicate web flag |
| Joint Mistral | 1 | $0.005348 | Compilation failed: undefined context variable |
| Scoped Mistral + Luna | 2 | $0.005278 | Compilation failed: malformed declaration |

All six calls cost $0.021155. Costs include every failed attempt; no arm received
a fallback, repair or reroll. Cache-neutral estimates and exact candidate patches
are in the [machine-readable report](../../benchmarks/fusion/multi-command-comparison-report.json).
These are gateway usage estimates, not provider invoices.

## Task and checks

[CLI issue 1228](https://github.com/cli/cli/issues/1228) requests both
`gh issue list -w` and `gh pr list -w`. The source revision is
`4b87f5b18a22207fd0d66b7fb1d68576d5f4697d`.

The [public probe](../../benchmarks/fusion/probes/cli-web-lists_test.go) checks
both commands, short and long web flags, default and explicit repositories,
and browser-error propagation. The unmodified source fails all 12 probe test
identities. The independent reference passes them and preserves all 398
original tests across 22 packages. An issue-only reference and a PR-only
reference each fail the missing command's checks. No model may edit tests.

This is a custom public-behavior evaluation. The upstream test patch depends
on private helper names absent from the issue, so no SWE-bench score or
canonical acceptance is claimed.

## Coordination failure and verifier correction

The scoped workers stayed inside their assigned files but both registered
the other command's web flag. File ownership did not separate command
responsibility. The resulting executables panicked during package initialization.

That outcome initially stopped the experiment because the verifier could
represent either compiler failure or a complete assertion run. The
[runtime-failure contract](https://github.com/openclaw/clawrouter/pull/2030)
adds a distinct, reject-only result: compilation succeeded, startup failed,
and zero assertions are certified by that failure receipt. The 169 assertions
that ran in other packages remain in the raw evidence; they are not called a
complete 410-check run.

The failure classifier requires complete package process records, no tests in
the failed executables, an initialization panic tied to changed candidate
lines, and the exact unaffected test roster. Timeout and incomplete evidence
remain unqualified. The already-paid first three requests were replayed
byte-for-byte after that correction. Only the original final two arms then ran.

The result supports keeping the joint baseline visible and making worker
responsibilities explicit. It does not justify selecting a worker pool by
default. A targeted repair of this saved failure is a separate follow-up.
