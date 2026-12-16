# Routing with combined visible verification

This prospective five-repeat replication passed its frozen descriptive routing gate. It uses independent calls for strong-only, uniform cascade and request-routed arms, with the same qualified combined visible verifier for every arm. Hidden checks run after all 45 selections.

| Arm | Hidden-qualified passes | Actual model cost | Cache-normalized cost | Total measured time | Median time |
| --- | ---: | ---: | ---: | ---: | ---: |
| direct-strong | 15/15 | $0.070075 | $0.135773 | 218.89s | 14.78s |
| cascade | 15/15 | $0.011817 | $0.019244 | 214.48s | 12.50s |
| routed | 15/15 | $0.051744 | $0.101105 | 223.85s | 13.95s |

Uniform cascade was the cheaper aggregate option: it cut actual model cost by 83.1% versus strong-only and total time by 2.0%. It missed the per-task latency constraint on varint, whose total time increased 13.1%. Routed execution met that constraint, but cost more and took longer overall than uniform cascade. The routed arm also took about 6.3 seconds longer than the descriptive cost-matched mixture below. Passing the strong-baseline gate does not establish superior routing intelligence.

| Task | Strong / cascade / routed passes | Fixed route | Routed actual cost / strong | Routed total time / strong | Routed median time / strong |
| --- | --- | --- | ---: | ---: | ---: |
| structtag | 5/5 / 5/5 / 5/5 | cheap-cascade | 0.304 | 1.014 | 0.877 |
| varint | 5/5 / 5/5 / 5/5 | strong-only | 0.990 | 1.025 | 0.838 |
| backoff | 5/5 / 5/5 / 5/5 | strong-only | 0.952 | 1.028 | 1.047 |

Routed aggregate ratios: actual cost 0.738, normalized cost 0.745, total time 1.023, median time 0.944. The gate requires all 45 outcomes to pass, both aggregate cost ratios at most 0.8, and total/median latency ratios at most 1.1 both overall and on every task. Passing this small descriptive gate does not establish statistical significance or production readiness.

## Verification and timing

The [combined visible-suite helper](fusion-visible-suite.md) was qualified against 34 saved candidates and controls before this run. Three reference warmups validate its exact source closures before paid calls. Every generated artifact then receives one combined original/public test invocation. Compilation and all named test outcomes determine acceptance; public metrics remain distinct from original-suite failures. Hidden fixtures are not included in visible verification.

Each arm timer includes request classification where applicable, credentials and provider checks, model generation, decoding, visible native verification, receipt validation and selection. Shared workspace setup, the three reference warmups, final timer-record writes and deferred hidden grading are excluded. All 45 arm timers completed. Orders rotate across the three arms; each arm occupies each order position five times overall.

The request-only rule remains unchanged: cheap cascade for structtag, strong-only for varint and backoff. Every cheap cascade permits one GPT-6 Luna draft and at most one fresh GPT-6.1 Sol fallback. Strong-only uses one Sol call. All model requests use medium reasoning, 8192 maximum output tokens, default tier and disabled response storage.

The [earlier live replication](fusion-live-routing-results.md) retains its failed per-task latency gate. Differences between studies cannot be attributed solely to the verifier: response samples, repeat count, warmup and provider/host load also differ. The separate [local verifier timing experiment](fusion-visible-suite-results.json) supplies the direct combined-versus-separate comparison.

## Accounting and cost-matched control

This run used 47 new model calls and 95 native invocations including three warmups. All drafts and fallbacks remain charged. Actual usage-derived model cost at the frozen tariffs was $0.133636, under the $13.085990 prospective maximum reservation. Tariff accounting is not invoice verification.

The task-independent mixture is an empirical expectation over the independently executed uniform-cascade and strong-only arms. Its probability matches observed routed total cost separately on actual and normalized bases; it is not an additional randomized live arm or a significance test.

- costMicros: strong-only probability 0.6853; expected passes 15.000/15; routed minus expected total time 6.35s.
- normalizedMicros: strong-only probability 0.7025; expected passes 15.000/15; routed minus expected total time 6.27s.

## Reproduction and limits

The [machine-readable result](fusion-combined-routing-results.json) binds source qualification, the visible-suite helper, timer, candidate patches and receipt hashes. Original source commits, licences, reference patches and fixture generation remain in the [source qualification](fusion-routing-holdout.md). Apply each candidate patch to its pinned upstream original and generate fixtures with `scripts/fusion-routing-tasks.mjs`. The backoff original example uses the qualified deterministic HTTP transport. Exact Go/runtime pins are recorded. Every published candidate patch was reconstructed against its original; the private audit replays recorded workflows and verifies native receipts without new inference.

These are three exposed tasks, not 45 independent tasks. The model pool uses one provider, and shared host/provider load is uncontrolled. This does not establish generalization to unseen repositories, cross-provider complementarity, capability composition beyond a single strong model, concurrent throughput or serving-path performance. Raw prompts, responses and personal paths remain private. No Worker, production defaults or deployment change.
