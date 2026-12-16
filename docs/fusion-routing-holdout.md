# Held-out routing continuation

This study was interrupted by a verifier exception after thirteen settled model calls. An audited continuation reused every completed call and check, rejected the malformed candidate, and completed the remaining planned work. One full wall-clock measurement was lost; the original primary latency gate remains incomplete and unqualified. Provider-request timing below is a secondary post-interruption diagnostic, not a substitute for that gate. The fixed routing rule is replayed from paired outcomes, not executed as a separate third arm.

| Task | Uniform cascade passes | Strong passes | Frozen route | Uniform actual cost ratio | Uniform provider-request time ratio |
| --- | ---: | ---: | --- | ---: | ---: |
| structtag | 3/3 | 3/3 | cheap-cascade | 0.086 | 0.568 |
| varint | 3/3 | 3/3 | strong-only | 0.105 | 1.056 |
| backoff | 3/3 | 3/3 | strong-only | 1.068 | 1.264 |

Across nine samples, replayed routing passes 9/9 and costs $0.034556 on the recorded tariff. Uniform cascade passes 9/9; direct strong passes 9/9. Routed provider-request total time is 70.75 seconds; these exclude credential setup and native verification. They are not end-to-end latency or concurrent throughput.

## Cost-matched workflow mixture (secondary timing)

A task-independent random choice between the uniform cascade and strong control is matched separately to the routed actual and normalized cost budgets. These are empirical expected outcomes using shared measurements, not independent randomized trials. The [mixture helper](fusion-routing-mixtures.md) documents router overhead and its lower-weighted-median convention.

- costMicros: control probability 0.4415; expected passes 9.000/9. Routed minus expected total time: -11.28s; lower p50 difference: -0.46s.
- normalizedMicros: control probability 0.5502; expected passes 9.000/9. Routed minus expected total time: -11.90s; lower p50 difference: -0.69s.

## Protocol and limitations

The rule uses only instruction text, before any response: explicit integer/precision/overflow requirements or zero-allocation requirements select strong-only; otherwise select the cheap cascade. It was motivated by the [earlier development panel](fusion-diverse-cascade.md), not fitted on these outcomes. The public rule is `scripts/fusion-task-routing.mjs`. Rule evaluation CPU time is recorded per pair and added to the replay; no model inference is used by the rule.

Actual calls use the pinned public `runVerifiedWorkflow` for the uniform cascade: one `openai/gpt-6-luna` draft, then at most one fresh `openai/gpt-6.1-sol` fallback on original/public rejection. There is no cheap repair. Direct controls are independent Sol calls. Requests use medium reasoning, maximum 8192 output tokens and the default tier. Orders alternate across nine pairs. Hidden checks run only after all public selections. Costs include all failed drafts/fallbacks; actual and cache-normalized values remain separate.

Completed pre-hidden wall measurements include credential setup, model invocation, visible verification and local bookkeeping; they exclude initial workspace setup and deferred hidden grading for both arms. The interrupted r7-policy measurement is null and is never imputed. Complete provider-request durations come from the per-call ledger and exclude both credential setup and native verification. Counterfactual timing uses that secondary basis consistently. The local shared host and provider load are uncontrolled. The result does not establish production latency, traffic representativeness, population reliability or capability composition. Three repeats of three tasks remain three unique tasks.

The complete experiment used 20 model calls and 59 native attempts, costing $0.073007. The continuation reused 13 paid responses and 24 completed native receipts; only 7 model calls and $0.030799 were new. No production or routing defaults changed.

## Source qualification and reproduction

The fixed source cohort was chosen from already-cached archives. Properties was rejected for recorded source overlap before constructing model tasks. The remaining three sources passed the recorded-input exclusion scan. This does not establish absence from pretraining; the tasks are exposed after publication.

- `alfatraining/structtag` v1.0.0: in-place key rename preserves identity, ordering and values; invalid/colliding/duplicate keys reject atomically.
- `multiformats/go-varint` v0.0.7: bounded batch append preserves destination contents on overflow and performs zero allocations when capacity suffices.
- `cenkalti/backoff/v5` v5.0.3: interval scaling uses exact floor arithmetic, permits safe final results after large intermediate multiplication, and rejects invalid inputs/overflow.

Original root-package coverage is 3, 9 and 13 top-level tests respectively. The backoff suite includes two original examples. Its first unmodified qualification timed out on the external HTTP example. A deterministic test transport now answers only its specified GET with status 200; exactly one such request is required. Original example bodies and output assertions are unchanged. The transport fixture is used only with the original/combined suite; it is not needed for the standalone added fixture splits.

`scripts/fusion-routing-tasks.mjs` exports the instructions, `routingFixture(label, hidden)` and `routingSupportFixtures(label)`. Apply a candidate or reference patch to its pinned upstream source, retain original tests, and write the public/hidden fixtures plus the backoff support fixture when running the original or combined suite. Source commits, archive hashes, licences, file hashes and qualification receipts are in the [machine-readable result](fusion-routing-holdout-results.json). Go 1.27.3 cross-compiles to the pinned Linux arm64 test image; module language versions remain unchanged.

Calibration passed original/public/hidden checks; deliberately broken implementations were rejected. Previously passing unchanged qualification receipts were reused, with byte-exact source-closure verification. All published patch artifacts are reconstructed against their pinned originals. Raw prompts/responses and personal filesystem paths remain private.

Future measurements can use [terminal operation timing](fusion-operation-timing.md) to retain durations when an operation throws. This does not reconstruct the missing timer in this study.
