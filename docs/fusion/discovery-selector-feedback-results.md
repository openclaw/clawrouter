# Discovery feedback: fewer selector errors, unchanged call count

Three repeated before/after pairs on one known CLI task produced fewer invalid
selector actions with the new file-bound hints. Both variants still used all
24 available calls, and the new feedback cost more in this sample. This is
evidence about discovery tool use, not a Fusion repair-quality gain.

[Machine report](../../benchmarks/fusion/discovery-selector-feedback-report.json).

| Metric across three runs per variant | Before | With bounds feedback |
| --- | ---: | ---: |
| Completed source handoffs | 3/3 | 3/3 |
| Model calls | 24 | 24 |
| Invalid selector actions | 5 | 3 |
| All rejected tool actions | 6 | 4 |
| Client-estimated cost, USD | 0.009087 | 0.011755 |

The 48 physical calls cost **$0.020842** in gateway client estimates, not
invoices. All calls settled. A successful handoff means the selected paths and
source hashes validated; it does not establish complete scope or correct code.
No repair model, native task verifier or hidden test ran in this comparison.

## Method

The [task](https://github.com/cli/cli/pull/3351) concerns pull-request state
handling. Every run received the same original text snapshot at
`216cfb631f6d1b34e7fc0529344fa367faee59c6`, the same public task text and the
same read-only policy. Tests, fixtures and non-Go files were protected.
Reference patches and hidden evaluator data were absent.

Both variants used OpenAI GPT-6 Luna at low reasoning, up to eight discovery
calls and 1,024 output tokens per call. Prompt history was capped at 32 KiB,
the request envelope at 64 KiB, and tool results at 8 KiB. The order was
before/after, after/before, before/after. Each run started a new conversation.
The two changed discovery modules came from
[the bounds-feedback change](https://github.com/openclaw/clawrouter/pull/1993);
other dependencies were shared.

The new feedback supplies known-file paths, line counts and read-only status
after an invalid selector. Invalid actions still consume turns. It neither
changes the requested action nor executes a corrected read automatically.
Only the middle pair reduced selector errors, from three to one; the other
two pairs each had one error per variant. All six runs used eight calls.

Selected scopes varied between the reopen command, the shared API file, or
both. Scope completeness was not tested. Model nondeterminism, shared prompt
caches and ordering can affect the comparison. Three repeats on one inspected
task are not six independent tasks and do not establish general savings.

## Interrupted harness and retained evidence

The first baseline completed before the original paired driver failed: its
copied runtimes used different ledger class identities. The new arm made no
request. That baseline's eight calls cost $0.003289 and were reconciled as
settled. Its ledger, usage metadata, handoff and tool-error records survived;
its raw response bodies were not flushed.

The continuation used shared ledger dependencies, passed a four-call mock
smoke test with no network, and ran only the five unstarted conversations.
It saved each response immediately. No completed baseline was rerun.
The machine report includes the import-only derivation and receipt hashes.

The last two pairs, whose raw responses were retained, show the same direction:
16 calls per variant, four versus two selector errors, and costs of $0.005798
before versus $0.007428 after. This sensitivity view does not remove the limits
of the small, known-task sample.

All 40 continuation response bodies remain in private research evidence. Raw
responses are not published, and the first eight are missing, so this report is
not a standalone raw reproduction package. No production routing or
deployment changed. The next gate is native end-to-end repair with final
held-out checks, rather than treating a valid source selection as a solved task.
