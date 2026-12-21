# Select a program using observed behavior

A caller with runnable examples can check each proposed program on those examples, then compare how two programs behave on additional inputs whose answers are unknown. The caller-side agreement cascade accepts separate model and comparison callbacks. Use the corroborated policy with a strong first model when you want independent support before replacing its answer.

```js
import {runAgreementCascade} from './scripts/fusion-agreement-cascade.mjs';

export function selectProgram({strongModel, peerModel, exampleCount, probeCount,
  invokeAndVerify, compare, signal}) {
  return runAgreementCascade({
    draftModel: strongModel, peerModel, fallbackModel: strongModel,
    selectionPolicy: 'corroborated',
    expectedTests: exampleCount, expectedComparisons: probeCount,
    invokeAndVerify, compare, signal,
  });
}
```

`invokeAndVerify({phase, model, signal})` owns dispatch, budget admission and native verification. Return `{artifact, costMicros, tests: {valid: true, assertions, passed}}` or `{artifact: null, costMicros, tests: null}` when a call yields no artifact. For the measured program policy, count a native pass only when all published examples pass **and** every additional probe produces a complete, correctly typed output. The comparator can then compare the verified vectors. Missing or invalid outputs make that program ineligible. Give the corroborated mode independently copyable artifacts, including private backing buffers for typed arrays. Every dispatched leg contributes its recorded cost, including a rejected fallback. `compare({first, second, signal})` receives copies of two verified artifacts. Use the same inputs, normalization and comparison count for both comparisons. Return `{valid: true, compared, mismatches, agreed}`. Only a complete comparison with zero mismatches establishes agreement.

- If the draft and peer pass verification and agree, return the draft after two calls.
- If the peer fails verification, keep the existing draft after two calls. The result's `passed` flag records whether that draft passed.
- If a verified peer challenges the draft, try the fallback. Replace the draft only when the fallback passes and agrees with the peer. Otherwise keep the draft.
- When the draft produced no artifact, call the fallback directly. There is no incumbent answer to preserve.

The result includes `agreement` for the draft/peer comparison and, in corroborated mode, `corroboration` for the peer/fallback comparison. A skipped comparison has value `null`. `steps` identifies actual model calls. Omitting `selectionPolicy` uses the existing fallback behavior, which can return a fresh fallback after an unconfirmed first pair.

## Measured tradeoff

With R1 first, Claude second and another R1 draw available, both policies had the same expected official test success on each of two historical panels. The corroborated policy saved 0.100 logical calls per task when weighting all 72 problems equally. The 64,800 draw triples share the same 72 problems. Across those triples, the new policy improved 280 full-suite verdicts and worsened 280. A weaker GPT first model favored the existing fallback policy.

| R1 / Claude / R1 | Default success | Corroborated success | Default calls | Corroborated calls |
| --- | ---: | ---: | ---: | ---: |
| First 40 tasks | 96.922% | 96.922% | 2.132 | 2.029 |
| Fresh 32 tasks | 94.160% | 94.160% | 2.121 | 2.024 |

On the fresh panel the corroborated policy requested a Claude peer on all 28,800 ordered triples (450 additional peer calls), and requested a third R1 on 702 (3,240 fewer R1 calls). These are counts from replaying actual archived candidates. Billing and deployment latency depend on the caller's providers. [Executable comparison](../benchmarks/fusion/fixtures/livecodebench-frontier-retries/corroboration-qualification.json) · [Original panel](../benchmarks/fusion/fixtures/livecodebench-frontier-retries/behavior-vote.md) · [Transfer panel](../benchmarks/fusion/fixtures/livecodebench-frontier-retries/behavior-transfer.md)
