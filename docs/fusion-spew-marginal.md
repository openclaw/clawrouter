# Spew continuation: cheap refinement and a solo control

Starting from the [qualified one-call Luna patch](fusion-spew-refinement.md), a second Luna call reduced held-out allocations from **365/2,832 to 172/1,295**. A Sol continuation reached **117/849**. Both preserve output hashes and pass the expanded behavior gates. The solo-Sol control reached **122/853**. The mixed chain has a small allocation advantage in this sample, with an additional cache-retention tradeoff.

This is development on previously exposed Go-spew v1.1.1 source. It is one sample per condition, not a prospective estimate of model superiority or a production routing result.

## What each condition received

The two continuations start independently from exactly the same verified Luna artifact. They receive the same public allocation feedback, original reference sources, original selected tests, 1,536 configuration cases and 36 pointer/writer cases. The nested allocation fixtures remain outside their requests. Each model gets one call, with the same output limit and reasoning-effort setting; Luna runs first. A stronger model is more expensive, so this is a marginal-contribution comparison, not an equal-spend contest.

The solo-Sol control starts from the unchanged release, with the same expanded checks and absolute public targets of 65 and 240 allocations. Its design was recorded after the first continuation response completed but before that patch or its public verdict was inspected. The shared first Luna call is counted once in campaign spending; a chain's cost includes that call when comparing paths.

| Path | Public allocations, 4 / 16 | Held-out allocations, 8 / 64 | Generation cost |
| --- | ---: | ---: | ---: |
| Original release | 130 / 492 | 622 / 4,881 | — |
| Luna seed | 73 / 267 | 365 / 2,832 | $0.006487 |
| Luna → Luna | 28 / 90 | 172 / 1,295 | $0.012295 |
| Luna → Sol | 8 / 11 | 117 / 849 | $0.127956 |
| Sol from original | 13 / 15 | 122 / 853 | $0.129294 |

The cheap continuation already meets both declared public targets and the additional held-out reduction target. The mixed continuation saves more allocations, at a higher generation cost. Against Sol alone, the mixed chain saves five and four held-out allocations (4.1% and 0.47%). Its sampled generation cost is $0.001338 lower, a small difference that should not be treated as a stable pricing advantage.

## Source changes and checks

The [Luna patch](fusion-spew-luna-continuation.patch) extends the seed's string-writer optimization to type names, quoted strings and struct field names. The [mixed patch](fusion-spew-mixed-continuation.patch) also reuses a quote buffer, caches immutable field names in a `sync.Map`, and removes eager pointer-map initialization. The [solo-control patch](fusion-spew-solo-control.patch) instead keeps field-name metadata within each dump, caches indentation and uses an inline quote buffer. All three patches apply directly to the original source commit, not on top of the seed patch. The [upstream ISC license](fusion-spew-LICENSE.txt) applies.

Applying each published patch to the pinned original reproduced the measured source byte-for-byte. All 15 original top-level tests/examples, 1,536 configuration cases and 36 pointer/writer cases pass before selection; the full run then checks the held-out profiles. The [existing replay fixtures and instructions](fusion-spew-refinement.md#reproduction) apply unchanged. Configuration and pointer/writer output must be compared with the baseline; a passing fixture alone does not establish equivalence.

The first paired run timed out during Docker container creation after both provider responses had settled. Recovery audited those same journals, reused Luna's completed public/configuration/pointer receipt and ran only missing native verification. It issued **zero** additional model requests and checkpointed each new phase. The initial failure remains separate from the recovered result.

## Warm timing

| Path | Public / 4, ns/op | Public / 16, ns/op | Held-out / 8, ns/op | Held-out / 64, ns/op |
| --- | ---: | ---: | ---: | ---: |
| Original release | 8,560 | 27,966 | 41,298 | 321,552 |
| Luna seed | 6,138 | 21,730 | 34,853 | 307,457 |
| Luna → Luna | 7,040 | 17,613 | 39,548 | 303,435 |
| Luna → Sol | 5,051 | 15,058 | 33,354 | 247,500 |
| Sol from original | 4,523 | 12,984 | 28,093 | 204,099 |

Each median uses three `testing.Benchmark` samples after an initial correctness call. Input construction and source/output checks stay outside the timed loop. Original/seed receipts were reused from the earlier timing batch; the continuations were measured later on the same shared host and pinned image. The solo timing needed one explicit startup retry, which reused all four completed rows. Full samples, bytes/op and allocation counts are in the JSON.

These observations do not establish a latency distribution or isolate host-load changes between batches. The cheap continuation is slower than the seed in two of four observed profiles despite fewer allocations. Allocation savings are not an across-the-board speedup. Solo Sol has the lowest observed latency in all four profiles, while the mixed chain retains the small allocation advantage.


The field-name cache holds entries for process lifetime. Its values contain immutable metadata, not source values, but this study does not bound growth across dynamically generated types. It also does not measure cold-start latency or establish race-detector/cross-platform qualification. The simpler Luna patch adds no global cache.

## What this says about fusion

A second cheap call can add substantial value after a passing first answer; stopping at the first valid artifact would miss that gain. A declared quality target still matters: once it is met, additional calls need to justify their cost. An offline replay through the landed helper starts from the verified seed, offers Luna then Sol, reaches 28/90 against the 65/240 target and skips Sol. It reuses authenticated native verdicts and makes no model calls; the Sol call in this controlled comparison was still charged, so the replay is not a refund. The cheap chain meets this study’s target for roughly one-tenth of the solo-Sol generation cost. The small mixed-versus-solo difference does not establish a general advantage for heterogeneous chains.

GitHub's [December 2026 engineering account](https://blog.github.com/ai-and-ml/copilot-fusion-1-among-coding-agents-at-one-third-the-cost/) describes routing among single-model, cascade and critique workflows while preserving a stable root conversation to protect prompt-cache reuse. This experiment tests bounded source handoffs. It does not establish those long-conversation cache savings, train a routing policy or reproduce Copilot Fusion.

[Machine-readable results](fusion-spew-marginal-results.json) include physical generation costs, selected-source keys, complete warm timing samples and receipt hashes. Raw model responses and full native receipts remain private. No Clawrouter default or upstream Spew release changed.

The [matched same-process follow-up](fusion-spew-matched-latency.md) reduces the earlier cross-batch timing confound. The mixed path fails its predeclared latency criterion in both processes; the earlier observations above remain unchanged.
