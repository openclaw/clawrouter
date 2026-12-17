# Readiness diagnostics: interrupted cheap-pool trial

The three-arm comparison did not complete. Direct Luna passed 2/8 public checks;
the Groq draft returned HTTP 400, which stopped the workflow before repairs,
fallback or the direct Sol baseline. This is an operational failure to resolve,
not evidence of a Fusion quality or cost gain.

| Arm | Requests made | Observed result | Accounting |
| --- | ---: | --- | --- |
| Direct Luna | 1 | 2/8 public checks; rejected | $0.002294 observed, $0.001944 cache-neutral |
| Groq → up to three Luna repairs → Sol fallback | 1 | Groq HTTP 400; no candidate or later calls | $0.005290 reservation remains held; actual cost unknown |
| Direct Sol | 0 | Not run | No charge attributed |

These are client estimates and reservations, not provider invoices. Total known
cost plus the retained hold is $0.007584. The failed request was not repeated,
and HTTP 400 was not treated as a free call. No original regression grading ran
on Luna's rejected candidate.

The [report](../../benchmarks/fusion/readiness-cheap-interrupted-report.json)
contains the frozen policy, public fixture and rejected Luna artifact hashes.
It does not fill in missing scores or compare an unfinished cascade with a
completed baseline.

## Qualification

The task is [PR #1689](https://github.com/openclaw/clawrouter/pull/1689), at source
`951be0c6a7f9156d985de4706fee29fd434412cc`, reference
`32b6b93ce7a918dc1b075fd21ab43fecbd87e8ca`. Rehearsal diagnostics must distinguish
fixture-snapshot failures from native-control failures and retain version-header
presence without exposing header values. Existing retry, single-release and
saved-thread behavior must remain intact.

The complete original snapshot had 2,809 files (32,686,005 bytes). Before any
model request, both base and reference passed all 58 original module tests.
The base passed 2/8 public checks; the reference passed 8/8. Fixtures were frozen
before reference access. Independent review corrected stage gating and added
stdout/stderr privacy checks before that access; there was no reference-assisted
fixture correction. The candidate-overlay runner also reproduced the reference's
8/8 result before inference.

Tests used Node 24.22.1 in a cached, network-disabled container, a loopback server
and a scripted app-server fixture. They used no actual Codex app server or
provider inference. The first container attempt failed because an absent mount
point could not be created under the read-only source; its replacement passed.
All eight owned native containers were removed and verified absent. No downloads
or additional compute hosts were needed.

## What this exposed

The small Groq protocol smoke from the previous experiment did not qualify this
larger repair request. The original Chat transport kept status and correlation
metadata but discarded the error envelope, so the cause of the HTTP 400 is
unknown. Do not infer a schema, context-length or model-quality failure from
status alone.

The follow-up [Chat diagnostic fix](https://github.com/openclaw/clawrouter/pull/1937)
adds bounded, allowlisted error classification for future requests. It cannot
recover the discarded response or determine this failure's cause. The reservation remains in the campaign ledger. This
report changes no production source or routing defaults.
