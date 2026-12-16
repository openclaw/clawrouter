# Cheap repair of a shared strong draft

The [parallel-draft experiment](fusion-parallel-screen.md) passed all three full suites but showed no cheap-model rescue. Its aggregate advantage also depended on different outcomes from independent strong-model draws. This experiment gives both repair models the same strong draft and asks whether a cheap repair can replace a more expensive one.

## Fixed policy and controls

One strong draft is generated and publicly verified for each of the same exposed Kong, repr and TOML tasks. A public pass ends the candidate route immediately. Otherwise, the cheap model gets that draft and its public-verifier feedback for one repair. A passing cheap repair ends the route; a failed cheap repair falls back to one strong review of the original strong draft.

The strong review is obtained for every source to provide an unconditional control. The conditional strong control uses it only when the shared prefix failed. It receives the original prefix and original public feedback, never the cheap model's output or its verification result. A failing review cannot replace a public-passing prefix. A missing prefix uses a labelled admission retry; it does not count as an artifact-repair rescue.

The five retained outcomes per source are the strong prefix, optional cheap-repair component, candidate route, conditional strong route and unconditional strong review. Skipped cheap repairs are explicit null outcomes with zero cost and time. Every selection is fixed before full-suite grading. No hidden result changes the schedule or requests another attempt.

The candidate pays for its prefix, any cheap repair and a strong review only if it needs that fallback. The conditional strong control pays for the same prefix and a review only if the prefix failed. Physical spending counts each shared call once. Attributed route time sums only its measured executed stages, excluding control calls obtained after that route has stopped. These policies share samples; they are paired comparisons, not independent trials.

The run permits at most nine model calls and twenty-seven native checks, including three reference warmups, with exact-file full-suite reuse recorded. A $3 stage cap bounds conservative reservations. Sources, public contracts, context, models and reasoning settings remain pinned to the previous panel.

## Prospective gate

The candidate must pass all three full suites, lose no source against either strong control, and exercise at least one full-passing cheap repair of an admitted, failing strong draft. Aggregate charged cost, normalized cost and attributed route time must each be no higher than conditional strong review. Per-source ratios remain visible. If all strong prefixes pass, the repair hypothesis is unexercised and the gate fails; no extra attempts are requested to manufacture a repair case.

A pass would justify replication on these exposed tasks. It would not qualify a production default or an unseen-task claim. Public patches, receipt hashes and consistency tests support auditing the report but cannot independently authenticate private provider or native execution.

## Result

The candidate and both strong controls passed all three full suites. TOML supplied one genuine cheap repair of a failed strong draft. repr's cheap repair failed and required the strong fallback; Kong's prefix passed and skipped cheap repair. The predeclared gate failed on latency: the candidate saved 4.9% charged cost and 13.9% normalized cost, but took 19.6% longer than conditional strong review.

| Policy | Full passes | Charged estimate | Normalized estimate | Attributed time |
| --- | ---: | ---: | ---: | ---: |
| Shared strong prefix | 1/3 | $0.055078 | $0.156712 | 129.9 s |
| Cheap repair component | 1/2 executed | $0.003510 | $0.005933 | 52.8 s |
| Candidate with strong fallback | 3/3 | $0.086202 | $0.209639 | 230.7 s |
| Conditional strong review | 3/3 | $0.090689 | $0.243528 | 192.9 s |
| Unconditional strong review | 3/3 | $0.166026 | $0.367658 | 364.0 s |

The cheap-repair row is an incremental component and excludes its shared prefix. Its third retained outcome is a skipped null, not a failed execution. The unconditional Kong review incurred a long response time after the prefix had passed; neither candidate nor conditional-control timing includes it.

| Source | Candidate path | Candidate/control charged cost | Candidate/control time |
| --- | --- | ---: | ---: |
| Kong | Passing strong prefix | 1.00× | 1.00× |
| repr | Failed cheap repair, then strong repair | 1.05× | 1.33× |
| TOML | Passing cheap repair | 0.61× | 1.09× |

On the shared TOML prefix, cheap repair cut route cost by 39.0% and normalized cost by 45.6%, with 8.6% higher route time. The selected patch passed the complete suite. This is a local cross-model repair result, not a whole-panel efficiency qualification. Spending time on repr's failed cheap attempt erased most of the aggregate savings.

The run used eight new model calls and nineteen native checks, costing an estimated $0.169536 and leaving $47.683812. Private replay checked all calls, checks, shared-prefix decisions and group accounting without new execution. All admitted patches reapplied byte-identically. The [complete result](../test/fixtures/fusion/cheap-rescue-results.json) preserves every attempted and selected outcome.

Further work should test when cheap repair is worth trying and whether less reasoning effort reduces its latency. Those are new hypotheses; they do not revise this failed gate. These are exposed development tasks and no production routing changes follow from this report.
