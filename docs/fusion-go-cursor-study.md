# Native Go review-cursor pilot

A fresh-to-recorded-inference Go repair passed all three policies, including the
withheld test. Cheap-first cost 88.95% less than strong-only and took 31.31% less
warm workflow time in this initial draw. Cheap-only also passed; this does not
show a collaboration-quality advantage. Three rotated repeats also passed the
cost and latency gates.

The [observations](fusion-go-cursor-study.json) retain every call's usage,
frozen tariffs and protocol/result hashes. The private harness and raw traces
are not published; hashes alone do not reproduce calls. No production routing,
deployment or default changed.

## Original task and qualification

The [Gitcrawl fix](https://github.com/openclaw/gitcrawl/commit/3c9e6d58548fa2655189b268a04e25f0ff586c0e)
rejects missing or repeated cursors while paginating review threads and their
comments. Only its original Go package and changed author tests were used.

Before inference, a deterministic split selected three test functions for
public feedback and one for withheld grading. Reference passes and parent
failures were verified separately for public, withheld and combined selections.
These are four test functions within one task, not four independent tasks.

Native execution used pinned Go 1.27.3 and an immutable, non-root Linux sandbox
without network access. Only standard-library imports were needed. Withheld
test declarations were excluded from model prompts and public feedback; final
combined grading followed all three policies.

## Fixed policies

Cheap-only could make two cheap calls, strong-only two strong calls, and cascade
one cheap call followed by one strong call. All received the same original
numbered source and public tests, with 8,192 output tokens per call and low
reasoning effort. Models were `openai/gpt-6-luna` and `openai/gpt-6.1-terra`;
weights were not pinned. The existing filtered compiler feedback and optional
compiler-marked redeclaration repair were available equally to every policy.
Neither a second model call nor a deterministic correction was needed.

| Policy | Full native events passed | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 4/4 | 1 | 0.000881 | 7.855 |
| Strong-only | 4/4 | 1 | 0.007577 | 9.774 |
| Cascade | 4/4 | 1 | 0.000837 | 6.714 |

All calls cost $0.009295. Costs use observed usage and frozen integer-nanodollar
tariffs, rounded upward to microUSD per call. They are not invoice reconciliation
or current price quotations. Workflow time includes model calls and public
validation, excluding shared compiler warmup and later combined grading.

The prespecified development gate required matching strong-only acceptance,
cascade cost below 90% of strong cost, and cascade time at most 120% of strong
time. This initial run passed. The fixed strong/cascade/cheap order, shared
caches and independent draws limit causal conclusions. One historical task
does not satisfy broader production qualification or erase earlier negative
results. Keep Fusion opt-in.

## Three-round stability check

The next run froze cheap / strong / cascade, strong / cascade / cheap, and
cascade / cheap / strong before inference. It reused the same task, split,
models and policies. These are repeated measurements of one exposed task,
not three new tasks. All nine policies passed all four selected native tests.
No strong fallback or deterministic correction was needed.

| Policy | Successful repeats | Calls | Total model cost USD | Pooled workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 3/3 | 3 | 0.002418 | 22.386 |
| Strong-only | 3/3 | 3 | 0.023081 | 31.671 |
| Cascade | 3/3 | 3 | 0.002498 | 23.111 |

Cascade used 89.18% less model cost and 27.03% less pooled workflow
time than strong-only. Every round passed the cost and correctness gate, and
the pooled latency gate passed. The repeats cost $0.027997; the initial draw
and repeats together cost $0.037292. Separate compiler warmups and later full
grading are excluded from these workflow times.

This is a stable development result for this selected repair, with no evidence
of improved quality over cheap-only. Shared caches, variable provider latency
and unknown training exposure remain limitations. It does not establish a
population-wide gain or meet the broader 30-unseen-task, three-trial gate.
