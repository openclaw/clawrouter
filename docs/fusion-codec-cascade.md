# Verified strong fallback after cheap repair

The [previous five-pair codec comparison](fusion-codec-replications.md) lost two strong-model successes because its single cheap repair did not fix visible failures. This follow-up runs the existing public `runVerifiedWorkflow` controller with a fresh strong fallback after unresolved visible checks.

The live cascade and independent direct Sol control both passed **5/5** full evaluations. The cascade used **$0.018781** in estimated model cost versus **$0.048500** for the controls, about **61% less**. It passed both predeclared cost gates. This is a result on one exposed task, not a production success-rate estimate.

## Result

| Round | Cascade path | Full evaluation | Cascade model cost | Direct Sol model cost |
| ---: | --- | --- | ---: | ---: |
| 1 | Draft | Pass / control pass | $0.001444 | $0.009478 |
| 2 | Draft | Pass / control pass | $0.001138 | $0.010248 |
| 3 | Draft → cheap repair | Pass / control pass | $0.003358 | $0.009268 |
| 4 | Draft → cheap repair → strong fallback | Pass / control pass | $0.010814 | $0.008818 |
| 5 | Draft | Pass / control pass | $0.002027 | $0.010688 |

In round 4, the draft failed several public decoding checks. Its cheap repair still failed the smaller-capacity check. The controller then called Sol with the original source, and that fresh fallback passed the original, public and hidden checks. It was a distinct response from the independent control. This directly exercises the recovery path absent from the previous cheap-only policy.

Three rounds stopped after the cheap draft; one stopped after a cheap repair. The escalated round cost more than going directly to Sol, so the aggregate saving depends on how often early exits work. Cache-normalized totals were **$0.025423** for the cascade and **$0.076152** for direct Sol. No public false accepts or lost strong successes were observed in this five-pair sample.

The complete study used **13 model calls and 36 native verification attempts**, for **$0.067281** in new model spend including the independent controls. All model and native receipts replayed successfully through the pinned controller without new provider calls. The [result manifest](fusion-codec-cascade-results.json) retains every call, selected and rejected artifacts, public checks, hidden results, accounting and receipt hashes.

## Latency trade-off

Median summed model-request time was **30.1 seconds** for the cascade versus **24.2 seconds** for direct Sol. Across five workflows, the totals were **155.6** and **122.1 seconds**. The fallback round took about **43.0 seconds** of request time versus **21.2 seconds** for its control.

These are descriptive provider/network request timings, excluding credential setup and native verification. They are not controlled end-to-end latency measurements. This result supports further evaluation for budget-sensitive work; it does not establish a faster interactive path.

## Fixed policy

```js
{
  strategy: 'cascade',
  draftAttempts: 2,
  fallbackAttempts: 1,
  fallbackMode: 'fresh',
  repairMissingDraft: false,
  maxAttempts: 3
}
```

The controller receives Luna as the draft model and Sol as the repair/fallback model. A passing cheap draft stops. A failing usable draft gets one cheap repair. If that still fails, one fresh Sol call receives the original task and source. A missing draft skips the cheap repair and can fall back once. Provider errors abort; they never authorize another call.

Each of five rounds has an independent direct Sol control. The order alternates between control-first and policy-first. Policy decisions use only original/public checks, and all hidden grading occurs after every policy finishes. A fallback response is never reused as its control.

This is an exposed-task follow-up on the same cached codec source, not five new tasks. No previous solution is supplied to a fresh draft or fallback. Every contributing call, including failed drafts and repairs, is included in policy cost.

## Interpretation

Both cost checks were recorded before inference: the repository's [fallback criterion](fusion-fallback-evaluation.md) of at least 20% savings, and the earlier, stricter 50% reference. Both also require every pair to pass at recorded and cache-normalized prices. Neither is a production qualification. Model-request timing is descriptive and excludes native verification; repairs and fallbacks can add latency.

The [controller snapshot](https://github.com/openclaw/clawrouter/blob/323f011070fe9de4ec611d57339a5947a87fe778/scripts/fusion-verified-workflow.mjs) and execution are hash-bound. The study adapter scopes API credentials to an inference child; native verification runs in the parent. Its interruption tests require pending work to settle and retain the full reservation for an aborted active call. No cancellation occurred during this trial. No gateway defaults or deployment change.

## Reproduce and limits

Use the [published codec fixtures](fusion-base36-append.md#reproduce) and the selected artifact hashes in the manifest to run the original/public/hidden suite. The manifest maps every generated artifact to a full patch against the same pinned upstream source, including the rejected drafts and repair. Each patch was applied and compared byte-for-byte with its recorded candidate.

Recompute both summaries with `summarizePairedCostReplications` from [the summary helper](fusion-paired-cost-replication.md), passing the manifest's `records` and `design`, with `maximumCostRatio: 0.8` and then `0.5`. The helper verifies complete declared pairs and recorded price totals; it does not authenticate caller-supplied receipts.

The prior 3/5 result and this 5/5 result use new generations. Their difference cannot be attributed solely to adding fallback. The within-round recovery above is the direct evidence for that path. Five repeats of one exposed task do not establish reliability or cost savings on other work. Prices are pinned tariff estimates, not verified invoices; native computation, test development and independent review are excluded.

The [three-task follow-up](fusion-diverse-cascade.md) measures a one-draft cascade on codec, exact parsing and ordered-map mutations, with a predeclared cost and latency gate.
