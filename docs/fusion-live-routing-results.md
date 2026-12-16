# Live three-arm routing replication

The independently executed routed arm did not pass the prospectively frozen descriptive gain gate. All 27 outcomes passed hidden checks, and routing reduced aggregate model cost by 32.6% and total measured time by 15.0%, but varint's routed median was 20.1% slower than direct strong, exceeding the allowed 10% regression.

This is a complete live replication on three previously exposed coding tasks. Every arm used fresh model calls; routed outcomes were not borrowed from the paired arms. Hidden checks ran only after all 27 visible selections. The earlier interrupted study and its missing timer remain unchanged.

| Arm | Hidden-qualified passes | Actual model cost | Cache-normalized model cost | Total measured time | Median time |
| --- | ---: | ---: | ---: | ---: | ---: |
| direct-strong | 9/9 | $0.041763 | $0.081181 | 150.45s | 16.26s |
| cascade | 9/9 | $0.009825 | $0.016004 | 158.33s | 15.26s |
| routed | 9/9 | $0.028147 | $0.055157 | 127.83s | 14.41s |

| Task | Strong / cascade / routed passes | Fixed routed strategy | Routed actual cost / strong | Routed total time / strong | Routed median time / strong |
| --- | --- | --- | ---: | ---: | ---: |
| structtag | 3/3 / 3/3 / 3/3 | cheap-cascade | 0.083 | 0.658 | 0.790 |
| varint | 3/3 / 3/3 / 3/3 | strong-only | 1.009 | 1.032 | 1.201 |
| backoff | 3/3 / 3/3 / 3/3 | strong-only | 0.987 | 0.912 | 0.954 |

Routed aggregate ratios versus strong-only: actual cost 0.674, normalized cost 0.679, total time 0.850, median time 0.886. The fixed gate requires all 27 outcomes to pass, both aggregate cost ratios at most 0.8, and total/median time ratios at most 1.1 both overall and on every task. The gate is descriptive, not a statistical or production qualification.

## Cost-matched mixture

The task-independent random-mixture control is a descriptive expectation over the independently measured cascade and strong-only arms. Its strong-model probability matches the actual routed budget separately on each cost basis. It is not a separately randomized live arm or a significance test.

- costMicros: strong-only probability 0.5737; expected passes 9.000/9; routed minus expected total time -25.98s.
- normalizedMicros: strong-only probability 0.6007; expected passes 9.000/9; routed minus expected total time -25.77s.

## Execution and accounting

The run used 28 new model calls and 83 native attempts, with no reused model responses. All 27 selected operations have completed terminal timing receipts. Every rejected draft and fallback is charged. Recorded model cost was $0.079735, under the prospective $7.851594 maximum reservation. These are usage-derived costs at the frozen tariffs, not invoice verification.

Each arm used the pinned public `runVerifiedWorkflow`: one draft and at most one fresh strong fallback for the cheap cascade; one strong attempt for direct-strong and routed strong-only. The fixed request-only rule selects the cheap cascade for structtag and strong-only for varint/backoff. Drafts use GPT-6 Luna or GPT-6.1 Sol, medium reasoning, 8192 maximum output tokens, default service tier and no response storage. The protocol caps the run at 39 calls and 105 native attempts.

The arm timer includes request classification where applicable, credential setup, provider/model checks, generation, artifact decoding, original/public native verification, receipt audit and selection. Initial shared workspace setup, the final timing-recorder write, and deferred hidden grading are outside this boundary for every arm. Arm order rotates within each task. The shared host and provider load remain uncontrolled; this measures the research runner, not production request latency. On varint, routed and direct-strong execute the same single-model strategy with independent samples; the median difference does not by itself establish causal routing overhead. The failed gate remains failed.

## Reproduction and limits

Source commits, licences, original tests, calibration and deliberate-mutant checks are pinned in the [earlier qualification](fusion-routing-holdout.md). The [machine-readable result](fusion-live-routing-results.json) hashes that unchanged qualification, the timer, every candidate patch and terminal receipt. Apply a patch to its corresponding pinned upstream source, retain original tests, and generate public/hidden/support fixtures with `scripts/fusion-routing-tasks.mjs`. The exact Go/runtime pins are included. The backoff original example keeps its deterministic HTTP test transport; hidden checks do not use that transport. Every published patch was reconstructed byte-for-byte against the cached original.

All three tasks were exposed before this replication. Nine repetitions per arm are only three unique tasks, and the two-model pool is from one provider. This does not establish unseen-task reliability, cross-provider complementarity, capability fusion beyond the best individual model, concurrent throughput or a production rollout. Raw prompts, provider responses and local filesystem paths remain private. The [summary helper](fusion-live-routing.md) validates the numeric comparison; the private receipt audit verifies the recorded workflow replay without new inference.

Recent evidence supports retaining this distinction: [the revised cascade-depth study](https://arxiv.org/abs/2605.06350v2) found little benefit from extra cascade depth in most of its tested comparisons, while [the verifier study](https://arxiv.org/abs/2609.01345v2) found that an in-loop verifier can hide delivered errors. Their workloads and metrics differ from this coding experiment; neither substitutes for our independent hidden checks.
