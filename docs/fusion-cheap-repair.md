# Try a verified cheap repair before a strong fallback

A failed draft can contain useful work that a small model can repair from public diagnostics. The existing caller-side cascade supports one same-model repair before a fresh strong fallback:

```js
import {runVerifiedWorkflow} from '../scripts/fusion-verified-workflow.mjs';

const result = await runVerifiedWorkflow({
  strategy: 'cascade',
  models: {draft: cheapModel, repair: strongModel},
  draftAttempts: 2,
  fallbackAttempts: 1,
  maxAttempts: 3,
  fallbackMode: 'fresh',
  repairMissingDraft: false,
  invoke: ({stage, model, draft, feedback, signal}) => generateReplacement({
    stage,
    model,
    originals,
    rejectedArtifact: draft,
    publicFeedback: feedback,
    signal,
  }),
  verify,
});
```

`generateReplacement` is the caller's adapter. It must reserve cost before dispatch, return `{artifact, costMicros}`, and honor cancellation. Every generated edit batch uses the same retained originals and source digests. During `draft-repair`, include the rejected proposal as diagnostic context and explicitly say it has not been applied. Ask for a complete replacement batch in original coordinates. A fresh fallback receives null draft and feedback. Verification failures alone authorize the next configured attempt; infrastructure errors stop the workflow.

This policy can consume three model calls when cheap repair fails. Account for that ceiling before enabling it. The verification callback owns its own resource limits. This is an optional caller configuration, with no Worker default or deployment change.

## Choose which failures receive a cheap repair

An optional `shouldRepairDraft({artifact, verification, signal})` callback can skip a repair when the public diagnosis is outside the cheap model's intended scope. For example, callers handling the supported Go test-output format can restrict repairs to whitespace-only differences:

```js
import {isWhitespaceOutputFailure} from '../scripts/fusion-diagnostic-workflow.mjs';

// Add to the cascade options above:
shouldRepairDraft: ({verification}) => isWhitespaceOutputFailure(verification),
```

Without the callback, repair behavior is unchanged. With it, `false` goes straight to the configured strong fallback; skipping does not consume a model-call slot or charge. `true` permits the cheap repair. The callback runs only when that repair would otherwise be eligible, after artifact recovery and public verification. A successful draft, an exhausted call limit, or a missing draft with `repairMissingDraft: false` bypasses it.

The callback may be async, receives isolated copies, and shares the workflow's cancellation signal and deadline. Its duration is included in total route time. Errors and non-boolean returns stop the workflow without another model call. The caller owns the diagnostic policy; this option does not establish that selective repair improves quality, cost or latency.

## Conditional repair study

The [results and repair patches](fusion-cheap-repair-results.json) cover the two failed cheap drafts in the earlier [47-generation routing study](fusion-combined-routing-results.md): one structtag grammar failure and one backoff compiler failure. Their earlier strong fallbacks passed. The new experiment supplied each rejected batch and its visible diagnostics to Luna, retaining original source coordinates. Hidden tests were excluded from prompts and selection.

A two-call pilot was followed by a separately frozen confirmation with three independent repairs per same failed draft. All confirmation generations preceded visible selection; all selections preceded hidden grading. Every attempt is retained in the result file.

| Confirmation path | Passes | Attributed model cost |
| --- | ---: | ---: |
| Original draft + new Luna repair | 6/6 | $0.005769 |
| Original draft + reused Sol fallback | 6/6 | $0.033957 |

All six repairs passed combined original/public tests and then hidden tests. Attributed model cost fell 83.0%; normalized cost fell 85.9%. The two pilot calls also passed. Across pilot and confirmation, eight new model calls cost $0.004016, with sixteen new native verification invocations. There were no new downloads or paid compute allocations.

A cached replay through the published workflow reproduced all eight successful `draft` → `draft-repair` paths, with original charges preserved and no fallback call. It made zero new model calls or native invocations.


These are two already exposed tasks and two reused initial drafts. The old strong-fallback draws are reused comparators, not fresh paired controls. Repeating repairs tests conditional repair stability; it does not measure how often fresh drafts will fail or establish performance across new tasks. Attributed path costs include the original draft each time for comparison. Actual new spend counts each repair generation once and does not repay the reused originals or baselines. No end-to-end latency advantage was measured.

The [bounded subset check](fusion-verified-edit-subset.md) remains a different option: it removes existing edits without another generation. On this routing panel, one complete proposal failed strict anchor admission and the other needed both edits; neither single-edit subset passed. That negative result is retained alongside the successful TOML recovery evidence. More subset search is not a substitute for semantic repair on these coupled edits.

Raw provider/native receipts remain private. The published hashes and patches support identity and integrity checks but do not independently prove execution. No production qualification or default-policy promotion follows from this study.

The [timed comparison with matched strong controls](fusion-repair-timing.md) follows up with fresh strong responses and measures the complete conditional repair stage.

The [full-workflow follow-up](fusion-full-repair.md) retained a latency regression despite all 27 outputs passing. Its candidate had different initial failure frequencies from the independent controls. Keep that limitation separate from the conditional repair result above.

The [low-effort full-workflow study](fusion-low-effort-workflow.md) changes the initial draft effort and measures the complete configured repair/fallback path on two exposed tasks.

Before testing further repair on the exposed TOML case, use the [expanded commented-value contract](fusion-commented-toml-contract.md). It catches a retained draft that the earlier one-case public gate accepted.

The [qualified-contract TOML cascade](fusion-toml-cascade.md) exercised three actual cheap repairs. All three selected outputs passed full grading, with lower model cost but higher latency than direct Sol. Its strict all-control gate failed.

On the exposed TOML case, the [repair-effort follow-up](fusion-toml-repair-effort.md) found that successful medium repair draws were not stable under fresh sampling. It provides no support for lowering repair effort.
