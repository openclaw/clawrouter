# Complete repair-before-fallback comparison

All eight cheap drafts passed immediately. Neither policy executed repair or strong fallback, so this run does not estimate the benefit of adding a repair stage.

This prospective comparison tests the complete route suggested by the [repair-effort probe](fusion-media-effort.md), rather than adding component timings from earlier experiments. It uses the fixed emitter and media-parser tasks, twice each. Both sources are already exposed development tasks.

The candidate starts with a medium-effort cheap draft, allows one no-reasoning cheap repair after a failed admitted draft, and then falls back to a fresh medium-effort strong answer if needed. The control starts with an independent medium-effort cheap draft and falls back directly to a fresh strong answer. Missing artifacts skip cheap repair. Provider or verifier exceptions stop the route.

Route order is counterbalanced within each source. Each route has its own model generations and live timer; no outputs are shared between policies. All eight route selections are fixed before full-suite grading.

| Policy | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Repair before fallback | 4/4 | $0.002282 | $0.003405 | 54.267s |
| Immediate fresh fallback | 4/4 | $0.000932 | $0.002055 | 36.763s |

The predeclared gate **failed**. It requires candidate 4/4 full passes, no quality loss, at least one actual changed-artifact repair rescue, and no higher total cost on either basis or total route time.
Observed ratios: usage-priced cost 2.4485; normalized cost 1.6569; route time 1.4761. Actual repair rescues: 0. Quality losses: 0.

| Case | Policy | Full suite | Stages | Route time |
| --- | --- | --- | --- | ---: |
| emitter-1 | repair-first | pass | draft | 10.058s |
| emitter-1 | fresh-fallback | pass | draft | 8.090s |
| media-1 | fresh-fallback | pass | draft | 11.488s |
| media-1 | repair-first | pass | draft | 17.191s |
| emitter-2 | fresh-fallback | pass | draft | 7.043s |
| emitter-2 | repair-first | pass | draft | 7.559s |
| media-2 | repair-first | pass | draft | 19.459s |
| media-2 | fresh-fallback | pass | draft | 10.142s |

The observed cost and time differences are between independent draft generations and their execution conditions; they cannot be attributed to an unexecuted repair policy. The zero-rescue result independently fails the gate.

A repair counts as a rescue only when an admitted draft failed public verification, the repair changed its source artifact, and the repaired selection passed both public and full tests. Merely retrying an unparseable answer does not qualify.

## Controller configuration

The candidate uses the existing published controller with these options. The caller must set medium effort for `draft` and `strong-fallback`, and no reasoning effort for `draft-repair`; the controller itself does not choose provider-specific effort settings.

```js
await runVerifiedWorkflow({
  strategy: 'cascade',
  models: { draft: cheapModel, repair: strongModel },
  draftAttempts: 2,
  repairMissingDraft: false,
  fallbackMode: 'fresh',
  fallbackAttempts: 1,
  maxAttempts: 3,
  invoke,
  verify,
});
```

## Evidence and limits

- The complete experiment used 8 physical model calls and 16 native checks, costing $0.003214. Every actual attempt is included, including rejected or failed drafts.
- Reported route time includes generation, verification and caller overhead. It is measured independently for each route, not reconstructed from earlier calls. Final-only grading happens afterward.
- The source contracts remain emitter public7/full8 and media-parser public26/full27. Their one-case preservation holdouts and original dynamic cases are retained.
- Independent drafts can differ in difficulty or quality. Pairing prompts and reversing order do not establish a matched-prefix causal effect. Per-case outcomes are shown above.
- Two repositories and two repetitions each are a small development panel, not production or unseen-source validation. Earlier experiment gates remain unchanged.
- No gateway default or deployment change is made. The configuration above remains an opt-in candidate, not a claim of general superiority.
- Published workflow revision: `8847538d37c5f4e71df69fc636857e9173c82d22`.
- Protocol SHA-256: `7baaeac50ebeb636dfb97841ffddcb4423cc10d3f33ed1145b03b3f05b7ae809`.
- Result SHA-256: `19a6e35c2d1abc45221414cf00c86ffaec7254f6379d7933b5c9deed1fac3090`.
- Source edits, response usage and published-controller decisions were independently replayed without further model calls. Raw prompts, completions and native receipts remain local; hashes identify that evidence but do not make the study fully publicly reproducible.
- Costs are computed from provider-reported token usage and pinned standard rates, not independently checked invoices. Normalized costs remove cache-price effects.

The cheap and strong models are [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), using Responses at the standard tier with a 4,096-token output cap.
