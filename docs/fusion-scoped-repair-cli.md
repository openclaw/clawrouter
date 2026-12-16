# Run scoped Fusion from local files

The opt-in caller connects [scoped workers](fusion-gateway-scoped-repair.md) to ordinary ClawRouter chat endpoints. It reads a local job, snapshots source files, reserves estimated model costs, and writes a verified artifact for review. It does not modify the original files or change the production `clawrouter/fusion` adviser route.

Provide a ClawRouter proxy key through `CLAWROUTER_API_KEY`. Save a `/v1/catalog` response obtained with that same key as `catalog.json`; select eligible model IDs from it. The caller uses [catalog-pinned pricing](fusion-gateway-pricing.md), while the gateway continues to enforce current permissions and server budgets.

```sh
node scripts/fusion-scoped-repair-cli.mjs \
  --config job.json \
  --catalog catalog.json \
  --out repair-run \
  --base-url https://router.example
```

`CLAWROUTER_BASE_URL` can supply the base URL instead. HTTPS and loopback HTTP are supported. The output directory must not already exist. Keys are not accepted as command-line arguments.

A job names the source root relative to its JSON file, editable files, optional `contextFiles`, worker assignments and a trusted local verifier module. For example, replace the placeholder model IDs below with IDs from your catalog:

```json
{
  "version": 1,
  "root": ".",
  "files": ["product.json", "shipping.json"],
  "instruction": "Make product.json contain exactly {\"currency\":\"USD\",\"amountCents\":1250} and shipping.json contain exactly {\"country\":\"SG\"}.",
  "workers": [
    {"id":"product","path":"product.json","model":"provider/small-model","reasoningEffort":"medium","readOnlyPaths":[]},
    {"id":"shipping","path":"shipping.json","model":"provider/small-model","reasoningEffort":"medium","readOnlyPaths":[]}
  ],
  "fallbackModel": "provider/strong-model",
  "expectedTests": 2,
  "verifierModule": "./verify-settings.mjs",
  "budget": {
    "trialBudgetMicros": 100000,
    "campaignBudgetMicros": 100000,
    "priorCostMicros": 0
  },
  "options": {"maxCompletionTokens":512,"editFormat":"line-range","preserveLineBoundaries":true}
}
```

Existing editable files must be nonempty when using line-range edits. Source and context paths must remain inside `root`, including after resolving symlinks. Their combined input is limited to 512 KiB. The job can also set `workerRepairModel` and the documented scoped-runner options in `options`: completion limit, reasoning effort, deadline, unique-search relocation, edit format, line-boundary preservation and compiler/test repair flags.

The verifier exports `verify(files, {phase, signal, root, expectedTests})`. It receives candidate `{path, content}` entries and must complete every required check, honor cancellation and finish its own cleanup before returning. It returns the [same verification contract](fusion-gateway-scoped-repair.md) as the library, including optional source-bound repair hints. Invalid, incomplete or interrupted verification cannot authorize a fallback or accepted artifact.

For the JSON example, `verify-settings.mjs` can check the data directly without executing generated code:

```js
import {isDeepStrictEqual} from 'node:util';

export async function verify(files, {signal}) {
  signal.throwIfAborted();
  const expected = [
    ['product.json', {currency: 'USD', amountCents: 1250}],
    ['shipping.json', {country: 'SG'}],
  ];
  let passed = files.length === expected.length;
  for (const [path, value] of expected) {
    try {
      passed = isDeepStrictEqual(JSON.parse(files.find(file => file.path === path)?.content), value) && passed;
    } catch {
      passed = false;
    }
  }
  return {valid: true, passed, assertions: expected.length};
}
```

The verifier module is trusted local code, loaded with the caller's permissions. For source-code repair, it must provide the appropriate isolated compiler/test execution. The CLI itself never executes candidate source. Verifier dependency provenance and test completeness remain the caller's responsibility.

The output directory contains:

- `inputs.json`: source/context digests, verifier/config/catalog digests and pricing pins. It omits source contents, prompts and credentials.
- `ledger.json`: reservations, settled estimates and unresolved charges. Reservations are persisted before dispatch; unknown outcomes remain reserved and block further calls.
- `result.json`: the completed runner result and source digests. `files` contains only the verified artifact, or `null` when the complete attempt failed verification.
- `failure.json`: a redacted failure status for interrupted or incomplete runs. It is written after outstanding model calls and verifier work settle.

Standard output is a compact cost/pass summary. Exit status is nonzero for failure, interruption or a final rejected artifact. SIGINT and SIGTERM cancel work and wait for accounting and active verification; an uncooperative verifier can delay exit. The caller does not retry an existing directory, resume uncertain calls, apply files or reconcile provider invoices. Review the artifact and check its source digests before applying it. For a later campaign run, supply an updated `priorCostMicros`; this local ledger does not discover other clients' spending.
