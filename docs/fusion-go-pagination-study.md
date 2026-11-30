# Native Go pagination pilot

A fourth small historical Go repair passed under cheap-only, strong-only and
cheap-first cascade policies. Cascade used 89.82% less model cost and 33.57%
less warm workflow time than direct strong. Each policy finished after one
call. Cheap-only also passed and was cheaper and faster than cascade, so the
result supports cheap-first routing on this task, not a collaboration benefit.

The [observations](fusion-go-pagination-study.json) contain every call's usage,
frozen tariffs and protocol/result hashes. Raw private traces and the harness
are not published; these hashes do not independently reproduce the calls.
No production routing, deployment or default changes follow.

## Original task and qualification

The task is the Google contacts adapter portion of a public
[Clawdex pagination fix](https://github.com/openclaw/clawdex/commit/f166adaa64c584af6fae8d6264bb855f7a29e473).
It bounds pagination and detects repeated or alternating page tokens while
preserving successful multi-page imports.

A fixed ten-candidate cached-history screen admitted one task. Seven candidates
required external imports and two lacked enough changed test groups. Exclusions
were retained without replacement. No model calls occurred during qualification.

Before inference, a deterministic hash partitioned the original changed tests
into three public tests and one withheld test. The reference passed and the
original parent failed the public, hidden and combined selections with complete
native receipts. No tests or production stubs were invented.

The original module and test file were preserved. A pinned Go compiler built the
test binary; execution used an immutable, non-root Linux sandbox with Git and
no network. Only standard-library and local imports were admitted. The compiler
matched Linux build constraints rather than following inactive Windows imports.
Repository test code did not execute on the host.

An initial comparison stopped before any model call because trimming unchanged
tests left unused imports. The corrected runner compiles the exact original test
file while executing only the selected names. Public prompts and repair feedback
exclude the withheld test; combined grading runs after all policies finish.
The failed preparation remains separate from this result and incurred no model cost.

## Fixed comparison

Each policy received the same author requirements, original numbered production
source and public tests. Each had at most two calls and 8,192 output tokens per
call, with low reasoning effort. The recorded model IDs were `openai/gpt-6-luna`
and `openai/gpt-6.1-terra`; independently pinned model weights are unavailable.
A public pass stopped generation. Order was cheap-only, strong-only, then cascade.

| Policy | Full selected tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 4/4 | 1 | 0.000686 | 8.165 |
| Strong-only | 4/4 | 1 | 0.007632 | 14.018 |
| Cascade | 4/4 | 1 | 0.000777 | 9.312 |

Costs apply frozen tariffs to observed usage, rather than reconciling invoices
or quoting current prices. Warm workflow time includes model calls and public
validation. It excludes a separately measured 42.714-second compiler warmup and
later combined grading. All three calls cost $0.009095 in total.

The prespecified development gate required both strong and cascade to pass,
with cascade below 90% of strong cost and no more than 120% of strong workflow
time. This observation passed. Fixed order, shared caches and one model draw
per policy limit its interpretation. The two cheap-model calls are independent
draws; their differences do not establish a causal policy advantage.

This task does not erase the earlier [Go hydration result](fusion-go-cascade-study.md),
where a necessary strong fallback cost more and took longer than direct strong.
Historical training exposure is unknown, and selected regressions are not the
project's full test suite. Broader frozen validation is still required.
