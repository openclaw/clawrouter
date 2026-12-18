# Fresh fallback after a rejected sequence

`runGatewaySequentialFallback` runs an ordinary verified sequence and permits
one fresh, whole-task model call when a stage has a conclusive test/compiler
failure or a source-edit admission rejection. A successful sequence stops
without buying the fallback.

```js
import {runGatewaySequentialFallback} from './scripts/fusion-gateway-sequential-fallback.mjs';

const result = await runGatewaySequentialFallback({
  sequence: sequenceOptions,
  fallback: {
    model: 'provider/strong-model',
    instruction: fullTaskInstruction,
    maxCompletionTokens: 4096,
    reasoningEffort: 'medium',
  },
});
```

`sequence` accepts the same options as `runGatewaySequentialRepair`. The fallback
model must be present in the shared pricing configuration; its request is
preflighted before the first sequence call. Its reservation is made only if
needed, against the same remaining ledger budget.

The fallback receives the original editable files and read-only context, not
the partially completed sequence. It must pass the final stage's full test
count and compiler gate. By default, the sequence verifier receives
`stage: 'fallback'`, `index: sequence.stages.length` and `final: true`. Supply
`fallback.verify` when the whole-task verifier needs a separate adapter.

The fallback's token allowance and reasoning effort default to the sequence's
global settings. All calls share one overall deadline and external abort signal.
There is one fallback call, without a further repair or fallback loop. Provider
errors, unknown charges, incomplete verification, cancellation, refusal and
truncated responses do not trigger it.

The result contains `publicPassed`, `artifact`, `costMicros`, `selected`,
`fallbackReason`, and the unchanged `sequence` and `fallback` results. Costs
include both paths' new calls exactly once; existing campaign spend stays in the
shared ledger. `selected` is `sequence`, `fallback`, or `null`. Rejected output
is never returned as the accepted artifact.

This is an opt-in library helper. The sequential CLI and existing sequence
defaults are unchanged. Integration tests establish execution and accounting
behavior, not a model-quality or production-routing gain.
