# Account for a gateway worker group

`createGatewayWorkerInvoker` connects the [ordinary gateway transport](fusion-gateway-transport.md) to the existing `SpendLedger`. It prepares every request, obtains every reservation estimate, persists the whole group's reservations, and then sends workers concurrently. All started siblings finish and reach accounting before the group returns or fails.

For a complete file-scoped repair operation, use the [verified scoped-repair runner](fusion-gateway-scoped-repair.md).

```js
import {createGatewayWorkerInvoker, drainGatewayWorkers} from '../scripts/fusion-gateway-workers.mjs';
import {runNativeCascade} from '../scripts/fusion-native-cascade.mjs';

const invokeGroup = createGatewayWorkerInvoker({
  transport: gateway,
  ledger,
  trialId: 'repair-1',
  quote: quoteFromPinnedTariff,
  estimate: estimateQualifiedUsage,
});

try {
  const result = await runNativeCascade({
    draftModel: cheapModel,
    fallbackModel: strongModel,
    expectedTests,
    invokeAndVerify: async ({phase, model, signal}) => {
      const group = await invokeGroup(buildWorkerRequests({phase, model}), {signal});
      if (group.receipts.some(row => row.receipt.disposition === 'refused')) {
        throw new Error('provider_refused');
      }
      return admitAndVerifyCompleteTask(group.receipts, group.costMicros, {signal});
    },
  });
} finally {
  await drainGatewayWorkers(ledger);
}
```

The named request-builder, pricing and verification functions belong to the caller. `buildWorkerRequests` returns one to eight `{id, body}` entries. Initial requests can assign one model to each file; a fresh fallback must use the original task, not failed-worker answers. Use `composeScopedEdits` to admit file ownership and verify the combined task. `admitAndVerifyCompleteTask` must return the native adapter contract: `{artifact, tests, costMicros}`. Rejected/missing artifacts have `tests: null`; usable artifacts require complete test counts. Model refusals or safety stops must end the affected workflow, not trigger another model.

A source artifact that conclusively fails compilation may instead have
`tests: {kind: 'compile-failed', valid: true, passed: false, compilerPassed: false, assertions: 0}`.
This records a failed compiler check, not a completed test suite. With
`fallbackMode: 'repair'`, the next model receives an isolated copy of that
artifact and the caller's explicit `publicFeedback`. A strong draft model can
therefore hand a compiler error to a cheaper repair model. Missing or
contradictory verification still stops the workflow; a successful repair must
pass the full expected test count.

`quote(handle, workerId)` and `estimate(receipt, workerId)` return nonnegative integer microUSD estimates. They may be asynchronous; each wait observes cancellation and a 30-second default deadline (`pricingTimeoutMs`). Estimators start independently, so a stalled estimate cannot prevent a sibling's known cost from settling. The quote receives the transport's immutable prepared handle; the estimator receives model identities, served tier, usage and whitelisted metadata, without completion content. Neither callback may guess unsupported tariffs, cache accounting, tool fees or modalities. An unqualified result must throw. Pricing callbacks must be pure calculations; the adapter cannot interrupt synchronous JavaScript or undo callback side effects. There is no default tariff and no hidden catalog request.

For supported ordinary chat offers, [catalog-pinned pricing](fusion-gateway-pricing.md) provides these callbacks and records their price provenance.

All returned and persisted amounts carry `costBasis: 'gateway_client_estimate'`. They are not authoritative gateway charges or provider invoices. The server must retain its own proxy-key budget enforcement. Callers must qualify conservative reservations and usage estimates against pinned pricing and retain pricing provenance separately. Use one accounting owner per ledger; do not mutate it or issue direct calls outside this adapter while a group runs. Persisted state must support conservative recovery after a crash.

Groups using the same ledger are queued, including groups from different invoker instances. Preparation or quote failure sends nothing. A reservation failure releases only that group's undispatched reservations. An explicitly unattempted call settles to zero. An attempted call with unknown usage or price retains its reservation and blocks the ledger; successful siblings still settle. An estimate above its reservation also blocks further calls. Accounting persistence failures stop execution. Cancellation does not abandon sibling settlement.

A surrounding workflow can return an abort before its in-flight adapter finishes accounting. Await `drainGatewayWorkers(ledger)` in `finally` before shutdown or reading final totals. The barrier covers groups already queued on that ledger; it does not stop another caller from queuing new work.

Successful results contain ordered `receipts`, safe `attempts` summaries, summed `costMicros` and the cost basis. Failure throws a fixed error code and safe `attempts` summaries, without generated content or provider exception text. Summaries retain request hashes, router correlation IDs and the known/unknown cost state. No retry occurs inside the adapter.

Tests exercise mocked gateway calls, actual anchored-edit composition, a complete-task verifier and the existing cascade's fresh fallback. They do not establish live gateway billing, process isolation, a general repair success rate or a production performance gain.

## Attempt identity

Each reserved worker receives a fresh local `attemptId`. The invoker persists
it in `attempt.gateway.attemptId` before dispatch, supplies it to
`transport.send(handle, {signal, attemptId})`, and returns it on the matching
entry in `group.receipts`. Attempt summaries retain it in `metadata`. Custom
transport instrumentation can use this value to bind completion-order events
to reservation-order ledger entries, even when request bodies repeat.

The ordinary gateway transport ignores this local option; it adds no upstream
header or request field. Provider metadata cannot replace the persisted attempt
ID, worker ID or request digest. Zero-cost reservations cancelled before
dispatch also retain their local identity and `metadata.attempted: false`.
Successful attempt summaries carry `metadata.attempted: true`; an uncertain failed send
stays reserved and blocks the ledger. An ID identifies a local attempt,
not proof of upstream execution or a billing receipt.

Older persisted entries are preserved as-is. They do not gain identities when a
new invoker starts; new attempts get independent IDs. Consumers requiring exact
call correlation must treat missing old identities as unqualified evidence.

Use the [offline comparison audit](fusion-comparison-audit.md) to reconcile these
identities, settled prices and artifact-bound full-test results before publishing
a paired benchmark summary.
