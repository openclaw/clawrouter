# Native Go numeric-ID pilot

All policies passed the initial Gitcrawl repair and three rotated repeats.
The repeats used 54.77% less model cost for cascade than strong-only, with
8.38% more pooled workflow time. However, one fallback round cost more than
strong-only, so the predeclared per-round cost gate failed. Cheap-only also
passed every final run; no collaborative-quality gain was demonstrated.

The [recorded observations](fusion-go-numeric-id-study.json) include all calls,
frozen usage tariffs, native validation timings and protocol/result hashes.
Private raw traces and the harness are not published; hashes alone cannot
reproduce the model calls. No deployment or production default changed.

## Task and native qualification

The [original Gitcrawl repair](https://github.com/openclaw/gitcrawl/commit/dab4d849f9562306da41267cda2b2fd6868a41a8)
preserves newly fetched numeric GitHub identifiers above the floating-point
precision limit across REST and GraphQL responses. Only its `internal/github`
package is selected. Other packages and previously stored identifiers are outside
this fixture.

Of three fixed candidates, two were excluded for active external dependencies.
The remaining task qualified against the original author tests: reference passes
and parent failures were verified for public, withheld and combined selections.
There are four test functions, three public and one withheld; their subtests
produce 26 native events. This remains one historical task.

A pinned Go compiler cross-compiled the original package and complete author
test file. Tests ran in a non-root, network-disabled Linux arm64 sandbox. Only
public names ran during repair and only public declarations entered prompts.
Full grading followed every policy; repository test code did not run on the host.

## Initial fixed comparison

Each policy received the same original numbered source, author requirements and
public tests. Cheap-only could make two cheap calls; strong-only two strong
calls; cascade one cheap call followed by one strong call on public rejection.
Every call used an 8,192 output-token ceiling and low reasoning effort. Recorded
models were `openai/gpt-6-luna` and `openai/gpt-6.1-terra`; weights were not pinned.

| Policy | Full native events passed | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Strong-only | 26/26 | 1 | 0.016967 | 10.570 |
| Cascade | 26/26 | 1 | 0.001721 | 5.758 |
| Cheap-only | 26/26 | 1 | 0.001706 | 6.069 |

These calls cost $0.020394. Costs use observed usage and frozen tariffs rounded
to integer nanodollars per token, then upward to microUSD per call. They are
not invoice reconciliation or current price quotations. Workflow time includes
public validation; shared warmup of 14.369 seconds and later full grading are
separate. Native phase timings describe preparation, compilation, sandbox
startup, upload, test execution, receipt conversion and cleanup.

The predeclared development gate required matching strong correctness, cascade
cost below 90% of strong cost and workflow time at most 120% of strong time.
This initial run passed. Fixed order, shared caches and independent draws limit
causal interpretation. It demonstrates cheap-first savings on this selected
case; with no fallback needed, it does not demonstrate a collaboration benefit.

## Three-round stability check

The follow-up fixed three rotated orders before making new calls: cheap /
strong / cascade, strong / cascade / cheap, and cascade / cheap / strong.
Source, public tests, original full grading, model settings and two-call caps
were unchanged. These are three repeats of one exposed task, not new tasks.

| Policy | Successful repeats | Calls | Total model cost USD | Pooled workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 3/3 | 5 | 0.008999 | 31.273 |
| Strong-only | 3/3 | 3 | 0.050601 | 27.772 |
| Cascade | 3/3 | 4 | 0.022888 | 30.098 |

All nine final candidates passed 26 selected native events. Three initial
cheap drafts failed compilation with the same Go variable redeclaration error.
Cheap-only repaired two of them with another cheap call; cascade repaired its
one rejected draft with a strong call. Rejected calls are included in costs
and workflow time.

Pooled cascade time stayed within the 120% limit. But its third round cost
$0.019262 versus $0.016867 for strong-only, violating the requirement that
**each** round save more than 10%. The combined development gate therefore
failed despite aggregate savings. The twelve calls cost $0.082488; separate
shared warmup is recorded in the observations.

The stronger fallback recovered a real failure, but cheap-only also recovered
its own failures. These independent draws cannot establish that either repair
policy has better quality. Native phase timings help locate local validation
overhead; they do not remove model variance or shared-cache effects. A useful
next development question is whether compile errors should receive a cheap,
diagnostic-guided repair before spending a strong-model call.
