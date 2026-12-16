# Live verified cascade with strong controls

The [whole-panel replay](fusion-challenger-complete.md) suggested that accepting a verified cheap draft and otherwise generating a fresh strong answer could outperform unconditional review on these tasks. This experiment runs that route prospectively on all three fixed sources instead of replaying saved responses.

Each cascade makes one fresh Luna call. A public failure, including an unusable artifact, triggers one fresh Sol call with the original task and no rejected-draft feedback. A public success ends the route. Independent controls generate a fresh Sol draft and then one Sol self-review. A failed self-review cannot replace a public-passing strong draft, but its cost remains charged. Cascade-first and control-first phase order alternate across Kong, repr and TOML.

The cheap-only outcome is the first cascade step, not another call. Strong self-review includes its own direct-strong prefix. This creates four outcomes per source with at most four physical calls. All twelve selections are fixed before full grading; exact matching full-test artifacts can reuse receipts explicitly.

## Timing and target

Cascade time covers the actual route through generation and public verification. Strong self-review time includes its own draft and review, run consecutively. Cheap-only time comes from the observed first cascade step. Shared control costs overlap; physical spending counts each generated response once. Cache-normalized costs are reported separately.

The predeclared cost-focused lead requires no source-level full-quality loss against strong self-review, at least one executed fallback rescue, at least direct-strong total correctness, aggregate charged and normalized cost no higher than direct strong, and aggregate elapsed time no higher than strong self-review. Per-source costs and latency ratios are reported even when the aggregate passes. This does not revise earlier cross-review or latency gates.

Passing would justify two more whole-panel repetitions. These are exposed development tasks, so the experiment cannot qualify a production default or establish generalization to unseen tasks. Native/provider receipts remain private; public hashes and consistency checks do not independently authenticate their execution.


## Result

The predeclared lead failed on quality: the cascade solved 2/3, while strong self-review solved 3/3. Both the cascade's fresh fallback and the independent strong draft failed repr's existing shared-reference formatting test. Strong self-review corrected that failure. Kong exercised a successful strong fallback, and TOML passed cheaply without escalation.

| Policy | Full passes | Charged estimate | Normalized estimate | Attributed time |
| --- | ---: | ---: | ---: | ---: |
| Cheap only | 1/3 | $0.004342 | $0.009157 | 76.7 s |
| Live cascade | 2/3 | $0.041220 | $0.115497 | 159.7 s |
| Direct strong | 2/3 | $0.046778 | $0.148412 | 110.9 s |
| Strong self-review | 3/3 | $0.103859 | $0.305812 | 225.4 s |

The cascade used 11.9% less charged and 22.2% less normalized cost than direct strong, with equal correctness on these three draws. It took 44.1% longer. Against strong self-review it was faster and cheaper, but lost one task. These tradeoffs do not meet the quality-matched gate.

| Source | Cascade outcome | Direct outcome | Strong self-review | Cascade/direct time | Cascade/self-review time |
| --- | --- | --- | --- | ---: | ---: |
| Kong | Pass, fallback used | Pass | Pass | 1.87× | 0.87× |
| repr | Fail, fallback used | Fail | Pass | 1.38× | 0.73× |
| TOML | Pass, cheap accepted | Pass | Pass | 0.80× | 0.39× |

The run made 11 new calls and 25 native checks. Physical estimated model spend was $0.145079, leaving $48.199786. The [result fixture](../test/fixtures/fusion/live-cascade-results.json) retains every executed attempt and the skipped-fallback evidence. Its private receipt replay covers all generation receipts, native checks and controller decisions without new execution; public consistency tests reproduce the recorded policy choices.

The next hypothesis is a bounded strong repair only after a fallback fails public verification, compared with the quality-matched strong self-review control. That is a separate future protocol. This run receives no extra retry, and its failed gate remains unchanged.

The [adaptive-cascade follow-up](fusion-adaptive-cascade.md) tests the bounded repair stage and reports its failed efficiency gate.
