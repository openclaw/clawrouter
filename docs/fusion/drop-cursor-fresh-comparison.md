# Fresh drop-cursor comparison: the small solo model wins

A fresh comparison on the previously exposed drop-cursor task found no fusion
advantage. A single Luna call passed the complete task contract and independent
source review at lower estimated cost than either sequence. The heterogeneous
sequence failed a changed-list check and panicked on a shorter list.

## Measured results

Every arm starts from the same original three files and receives the same task
and preservation requirements. Joint arms have 6,144 output tokens; each sequence
has three 2,048-token stages. No arm can retry, repair or buy a fallback. All
seven calls dispatched before an evaluator interruption remain counted; only
the undispatched eighth call was subsequently run.

| Arm | Calls | Client estimate (USD) | Uncached-input estimate (USD) | Qualification |
| --- | ---: | ---: | ---: | --- |
| Sol joint | 1 | $0.032998 | $0.032998 | 11 public + 13 original; source clear |
| Luna → Luna → Luna | 3 | $0.005263 | $0.004525 | 11 public + 13 original; source clear |
| Sol → Luna → Mistral Small | 3 | $0.035400 | $0.030414 | Changed-list failure and shorter-list panic |
| Luna joint | 1 | **$0.002450** | **$0.002177** | 11 public + 13 original; source clear |

Models are `openai/gpt-6.1-sol`, `openai/gpt-6-luna`, and
`mistral/mistral-small-2603`. OpenAI calls use medium reasoning; the Mistral call
sends no reasoning-effort field. Arm order is the table order. Each sequence stops
at its first rejected stage. Intermediate checks cover original regressions,
not completion of the new behavior.

Total new inference in this comparison is **$0.076111 across eight calls**.
These are client estimates from observed usage and frozen catalog rates, not
invoice-settled charges. Normalization reprices the same observed prompt tokens
at ordinary input tariffs while retaining output tokens and service tiers.
There were no cache-read tokens; cache-write premiums explain the differences.
This is not a measurement of cold-start latency or billing.

The small sequence is cheaper than the strong joint arm, but that alone does
not establish a fusion gain: the small joint arm also passes and costs less.
The mixed-provider sequence is both more expensive and unsuccessful.

## Task and evidence

The task derives from [gRPC issue 2623](https://github.com/grpc/grpc-go/issues/2623),
instance `grpc__grpc-go-2631`, at
`914c52b240b05e4562b1d09e5e7cf3c57495d442`. Editable files are
`grpclb_picker.go`, `grpclb.go`, and `grpclb_remote_balancer.go` under
`balancer/grpclb`.

The public contract explicitly includes preserving a shared cursor across
published picker generations for an unchanged server list, isolating cursor
state for a changed list, and preserving backend-snapshot safety when the list
shrinks. These are development preservation checks added during prior work;
this is an amended, heavily exposed task, not a held-out benchmark score.

Fresh controls passed before model calls: the original code passed all 13
original package tests but only 5/11 public checks; the independent positive
witness passed all 24. The witness was excluded from model inputs. Native Go
1.23.5 runs used cached Linux ARM64 inputs, networking disabled, two CPUs and
2 GiB, serialized on one existing runtime.

The three source-qualified solutions keep backend snapshots separate from the
shared cursor and detach cursor generations when the list changes. The mixed
sequence reused the cursor after a changed list; its final worker changed only
comments at the reset site. The full public gate caught this behavior.

## Evaluator interruption and continuation

The mixed candidate's panic prevented later tests from running. The original
native wrapper asserted an exact complete roster before writing its result,
so the primary comparison stopped after seven model calls. Its original output,
failed wrapper execution and retired container were preserved.

A separate evaluator revision records the real exit status before assessment.
It accepts a passing candidate only with the exact full roster. A recognized
Go testing panic in an expected test, with a failed package and nonzero exit,
can only yield a runtime rejection with **zero certified assertions**. Unknown
interrupted tests and incomplete positive runs remain rejected. Five focused
classification tests and three native controls qualified that revision: the
positive witness still passed 11 and 13 checks, and the exact mixed candidate
was rejected again. This required no new model response.

Only then was the still-undispatched Luna joint arm run, with its original
request bytes unchanged. No earlier model call was repeated or charged twice.
The final native work comprises four initial controls, nine primary attempts,
three evaluator checks and two runs for the remaining baseline. All containers
were retired. The interrupted primary run is not presented as an uninterrupted
experiment.

## Implication

Keep model diversity and sequencing optional. This case supports a cheaper
solo baseline, not a promotion of cross-model fusion. The separate
[CLI comparison](cli-draft-recovery.md) and this case must not be pooled into a
success-rate claim: their contracts, development history and policies differ.

Workflow timing includes different numbers of native checks and a later
continuation; there is no latency-win claim. More independent cases and paired
repetitions are needed before changing default routing. The
[machine-readable results](drop-cursor-fresh-comparison-results.json) retain the
failed arm and all costs.
