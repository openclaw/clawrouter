# TOML repair with the qualified public contract

The [public-contract qualification](fusion-commented-toml-contract.md) caught a retained draft that the earlier one-case verifier accepted. This study tests complete workflows using that stronger visible gate on fresh model draws.

One previously exposed TOML task receives three independent runs of each policy:

- Candidate: GPT-6 Luna at low effort, then at most one medium-effort Luna repair, then a fresh medium-effort GPT-6.1 Sol fallback.
- Current route: medium-effort Luna, then a fresh medium-effort Sol fallback.
- Direct strong: one medium-effort Sol draft.

All arms receive the same source and visible tests, except for model and reasoning effort. Repair receives the rejected edits and public diagnostics, with every replacement still anchored against the original source. Fresh fallback receives neither. A missing candidate artifact skips cheap repair. Each policy stops after visible verification passes; provider errors stop execution rather than authorizing retries.

Visible verification includes the original tests, fixture data and declared skip plus the 150-case commented-value contract. Full grading retains the original hidden suite and also reruns the public contract. All nine public selections finish before full grading. The new public contract includes behavior learned from a previously exposed failure, so this is development evidence, not fresh held-out evaluation.

The full operation timer includes policy selection, admission, credential setup, every model call, decoding and visible verification. A known reference warms the native harness before measurement. Hidden grading is excluded. The predeclared gate requires all nine workflows to pass, candidate actual and normalized costs at most 80% of both controls, and total and median time at most 110% of both controls.

The candidate passed 3/3 full grades, versus 2/3 for the current route and 1/3 for direct Sol. Compared with direct Sol, candidate model cost fell 67.6% while total operation time increased 38.3%; compared with the current route, cost fell 82.1% while time increased 21.5%. This is a quality and cost lead on one exposed task, with a latency penalty.

The gate **did not pass**: the controls were not all correct, and candidate latency exceeded the 110% ceiling. Full-grading failures remain in the result: 1/current, 2/strong, 3/strong.

| Policy | Full passes | Model cost | Full operation time | Median time |
| --- | ---: | ---: | ---: | ---: |
| candidate | 3/3 | $0.010144 | 112.31 s | 33.79 s |
| current | 2/3 | $0.056698 | 92.45 s | 24.65 s |
| strong | 1/3 | $0.031350 | 81.20 s | 28.46 s |

| Candidate versus | Actual cost ratio | Normalized cost ratio | Total time ratio | Median time ratio |
| --- | ---: | ---: | ---: | ---: |
| current | 0.179x | 0.299x | 1.215x | 1.371x |
| strong | 0.324x | 0.119x | 1.383x | 1.187x |

The candidate executed 3 cheap repairs and 0 strong fallbacks. The complete experiment used 13 physical model calls and 22 native checks for $0.098192 in new model usage. Every failed generation is included. Costs use frozen tariffs and recorded provider usage rather than billing invoices.

The [complete results and generated patches](fusion-toml-cascade-results.json) preserve every outcome. Deterministic replay reproduced all nine controller paths and checked all generation and native receipts without new calls. Public hashes identify the private receipts but do not make their execution independently verifiable.

Three repetitions of one exposed task do not establish population performance or deployment readiness. No Worker, routing default or provider configuration changed.

The [fresh repair-effort replication](fusion-toml-repair-effort.md) did not reproduce the three successful medium repairs: identical request contents produced only one full pass in three new draws. Keep that instability with the original result; lowering effort did not fix it.
