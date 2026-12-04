# Native Go empty-page pilot

The initial selected Go repair passed all three policies with large cost and
timing savings. Three rotated repeats retained an 88.01% model-cost reduction
for cascade versus strong-only, but took 45.19% more pooled workflow time.
The repeat therefore failed its prespecified latency gate. Cheap-only also
passed every run; no strong fallback or collaborative-quality gain was shown.

The [recorded observations](fusion-go-empty-page-study.json) include every
call's usage, frozen tariffs and protocol/result hashes. The private harness
and raw traces are not published; hashes alone do not reproduce the calls.
No production routing, deployment or default changed.

## Task and native qualification

The task covers only the Google contacts adapter in the
[original Clawdex fix](https://github.com/openclaw/clawdex/commit/968fad24fe4384012bb8dee3465bf59ae4d20713):
accept empty contact envelopes and continue when an empty page carries a next
page token. Database-adapter changes from that commit were excluded.

The original changed tests were partitioned before inference. One test function
was public; the other, containing three original subtests, was withheld. Thus
there are two test functions and five native test events, not five independent
tasks. Reference passes and parent failures were verified separately for public,
hidden and combined selections. No task replacement or invented test was used.

The exact original test file compiled with a pinned Go compiler. Native execution
used an immutable, non-root Linux sandbox with Git, no network, and only standard
library and local imports. Only selected names ran; withheld declarations were
excluded from model prompts and public feedback. Combined grading followed all
three policies. Repository test code did not execute on the host.

## Fixed comparison

Each policy received the same original numbered source, author requirements and
public test. Cheap-only could make two cheap attempts, strong-only two strong
attempts, and cascade one cheap then one strong attempt. Every call had an 8,192
output-token limit and low reasoning effort. Recorded model IDs were
`openai/gpt-6-luna` and `openai/gpt-6.1-terra`; model weights were not pinned.

| Policy | Full native events passed | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 5/5 | 1 | 0.000574 | 9.075 |
| Strong-only | 5/5 | 1 | 0.005490 | 9.198 |
| Cascade | 5/5 | 1 | 0.000588 | 4.394 |

Costs use observed usage and frozen tariffs rounded to integer nanodollars
per token, then upward to microUSD per call; they are
not invoice reconciliation or current price quotations. All calls cost
$0.006652. Workflow time includes model calls and public validation, excluding
12.162 seconds of shared compiler warmup and later combined grading.

The prespecified development gate required strong and cascade to pass, cascade
cost below 90% of strong cost, and cascade workflow time at most 120% of strong
time. This run passed. Fixed order, shared caches and independent model draws
limit causal conclusions about latency or policy differences.

This is another selected historical task in the same package as an earlier
pagination repair. It is correlated evidence, with unknown training exposure,
and selected tests do not represent the full project suite. It does not erase
the [earlier fallback cost regression](fusion-go-cascade-study.md) or satisfy
broader production qualification.

## Three-round stability check

A follow-up fixed three policy orders before making new calls: cheap / strong /
cascade, strong / cascade / cheap, and cascade / cheap / strong. It reused the
same source, tests, model configurations and two-call ceilings. These are
repeated measurements of one exposed task, not three new tasks. Combined
grading again waited until all nine policies finished.

| Policy | Successful repeats | Calls | Total model cost USD | Pooled workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 3/3 | 3 | 0.002012 | 27.744 |
| Strong-only | 3/3 | 3 | 0.016385 | 17.688 |
| Cascade | 3/3 | 3 | 0.001964 | 25.681 |

Every repeat passed the five selected native events. Each round's cascade cost
was below 90% of strong-only cost, including normalized cost. But pooled cascade
time exceeded 120% of strong-only time, so the combined development gate failed.
The repeats cost $0.020361, excluding a separate shared warmup. The normalized
cost check uses uncached-equivalent floating-point tariffs; its one-microUSD
rounding differences are retained in the observations.

The third cascade run took 14.185 seconds, including 3.171 seconds of recorded
model HTTP time. The difference includes local orchestration and validation;
these measurements do not identify a specific cause of the delay. This is a
reason to retain full workflow timing rather than report model time alone.
The initial single-run latency win is not a stable result.
