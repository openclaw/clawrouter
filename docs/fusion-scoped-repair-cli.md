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

For parallel workers, set `workers[].maxCompletionTokens` to give a file a smaller
output allowance. For example, a job with `options.maxCompletionTokens` set to
3,072 can give a wrapper file 1,024 tokens and leave the implementation file at
3,072. The cap applies to that worker's draft and localized repairs. The joint
fallback uses the job limit. A joint initial request takes its limit from the job.

For an explicit-file job, `"options":{"editFormat":"full-file"}` asks each worker
for its assigned file's complete source contents. The response is
`{"files":[{"path":"a.txt","content":"complete source"}]}`; the fallback must include
all configured files. Nonempty originals and returned files are limited to
16,000 JavaScript string code units each, with the existing combined edit-byte
limit retained. Source digests, ownership and full verification still apply.
This mode rejects discovery, source windows and line/anchor recovery options.
It does not change source files in the checkout; only verified output is published.

Existing editable files must be nonempty when using line-range edits. Source and context paths must remain inside `root`, including after resolving symlinks. Their combined input is limited to 512 KiB. The job can also set the top-level fields `workerRepairModel` and `workerRepairReasoningEffort`, plus the documented scoped-runner options in `options`: completion limit, reasoning effort, deadline, unique-search relocation, edit format, line-boundary preservation and compiler/test repair flags. `workerRepairReasoningEffort` changes only an enabled localized repair; omitting it preserves that worker's effort. For example, set it to `"medium"` alongside a stronger `workerRepairModel` while the initial workers remain at `"low"`.

`"options":{"verifyCompletedWorkersOnTruncation":true}` can retain admitted edits
when another worker reaches its output limit. The other file stays unchanged and
the complete task must pass the trusted local verifier. This may avoid a fallback
call; it does not erase the truncated call's cost or change the default behavior.
Verification receipts identify the omitted workers.

## Resume a retained failed draft

After an explicit `options.initialOnly:true` run retains a complete failed
candidate, set `resumeFrom` to that output directory (relative to the new job
file). Keep `options.initialOnly:true` and choose `options.workerRepairSource`
explicitly. Use `"candidate"` to edit the saved draft or `"original"` to start
the assigned file again from its frozen source with the current verifier's
feedback. Other files keep their saved edits in the assembled repair. Enable
the desired worker repair flags. Use a new output
directory and carry at least the previous ledger's entire
`spentOrReservedMicros` into `budget.priorCostMicros`.

Use a trusted local output bundle; hashes record provenance rather than authenticate
its author. The CLI reads its `inputs.json`, `result.json` and `ledger.json`. Editable
source and read-only context must match their recorded hashes. Unknown costs,
blocked ledgers, inconsistent accounting, incomplete candidates and escaped
file links stop before output creation or model calls. Each saved JSON file is
limited to 8 MiB; candidate contents together are limited to 512 KiB.

If a regression test was written after the saved run, keep its original
`contextFiles` and set `"resumeContextFiles": ["tests/regression.go"]` in the
new job. The CLI verifies the saved inputs first, then reads the added files
under the same root and byte limit. Both context lists together allow 32
distinct files. A worker with a `readOnlyPaths` allowlist must include the new
path to see it. The new bundle records each added path and its content hash.
To resume from that bundle, include the combined context in `contextFiles`.

The current verifier checks the retained candidate again before any repair.
A passing candidate needs no model call; a failed candidate can use the newly
configured repair model. Initial workers are not called again, and saved pass
flags never establish acceptance. The new ledger carries prior spend as its
prefix and records only new attempts. `inputs.json` records saved-file hashes,
candidate hashes and prior spend; the summary adds `resumed:true`.

In a four-call test on [quick-format-unescaped #36](https://github.com/pinojs/quick-format-unescaped/pull/36),
Luna and Mistral Small each received the same failing numeric-placeholder
example with either the original source or a saved Luna draft. Luna from the
original passed all 68 original and 84 updated upstream assertions and agreed
with the reference on all 135 additional numeric cases. Luna from its draft
passed the original suite, failed the updated suite at assertion 63 and agreed
on 123/135 numeric cases. Neither Mistral call passed the updated suite.
The fresh Luna call cost $0.000478, the saved draft cost $0.000307 and its Luna
correction cost $0.000583. Charging the saved draft to both paths gives
$0.000785 and $0.000890 respectively. The four new calls cost $0.001795 total.
Each cell had one draw on a previously studied task.

A separate live CLI run rechecked the saved draft at 10/11 visible checks,
sent the single failed assertion with the frozen source, and reached 11/11
in one $0.000479 call. Its output matched the public upstream source byte for
byte. It passed the 84-assertion suite, 135 numeric cases and 216 mixed format
cases. Including the original draft, this path cost $0.000786. Prior exposure
to the historical public fix is possible.

This first continuation mode supports explicit scoped workers only. It rejects
joint, discovery and mentor workflows. The previous bundle and source files stay
unchanged. A rejected complete candidate can be retained for another explicit
continuation; an unknown-cost attempt cannot be resumed through this option.

### Resume after a browser packaging failure

A repair to an ESM entry can pass every Node check and still fail the browser build. For this case, the initial CLI job used the upstream package suite as its verifier and enabled `initialOnly`. The suite checked module identity, cache reloads, browser bundling and TypeScript resolution. A Luna draft passed three checks and failed bundling. The CLI retained the failed candidate.

The continuation used the same editable file, read-only sources, verifier and test count. Apply these fields to a copy of the first job and choose a fresh output directory. Carry the first ledger’s `spentOrReservedMicros` into `budget.priorCostMicros`. This example carried 1,176 microdollars.

```json
{
  "resumeFrom": "initial-bundle",
  "options": {
    "initialOnly": true,
    "initialStrategy": "scoped",
    "editFormat": "full-file",
    "workerRepairSource": "candidate",
    "repairWorkerOnTestFailure": true,
    "maxWorkerRepairRounds": 1,
    "maxCompletionTokens": 2048,
    "requireCompilerVerification": true,
    "reasoningEffort": "medium"
  }
}
```

The verifier ran all four checks again on the retained candidate. It attached the following hint only when the browser test was the sole failure.

```js
verdict.workerRepair = {
  path: 'esm/wrapper.mjs',
  feedback: 'The upstream browser bundling test failed. Preserve the passing entry-point, reload and type checks.',
};
```

Each of four independent continuations started from that same actual draft. Each made one live model call. With the hint above, Luna passed all four upstream checks and all four separate Node checks. Mistral Small failed the package gate. A second hint included the specific missing-default-export diagnostic. Neither model passed with that hint. Luna fixed the named export error but kept a CommonJS dependency whose `require` then failed when the emitted ESM bundle ran. These are single observations per model and hint.

The initial draft cost $0.001176 and the successful Luna retry cost $0.001510, totaling $0.002686 at the recorded gateway tariffs. All four independent retries together cost $0.006022. Replaying the two successful-path responses through the CLI reproduced the two original request-body hashes, the initial rejection and the accepted continuation. The replay made zero live provider calls. The first-stage comparison and package checks are available in the [second-package benchmark](https://github.com/openclaw/clawrouter/pull/2070).

## Discover files before repairing

An optional `discovery` block lets a model inspect a larger candidate inventory
and select the repair files. In this mode, `files` is the verified source
inventory, not the editable scope. Omit `workers` and `contextFiles`; the
discovery handoff supplies both. For example:

```json
{
  "version": 1,
  "root": ".",
  "files": ["src/format.js", "src/caller.js", "test/format.test.js"],
  "instruction": "Fix formatting in the shared helper and preserve its callers.",
  "discovery": {
    "model": "provider/small-model",
    "workerModel": "provider/small-model",
    "modelInput": {
      "instanceId": "example-format-fix",
      "repository": "example/project",
      "baseCommit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "issues": [{"number": 1, "title": "Formatting fails", "body": "Fix the shared formatting behavior and its callers."}]
    },
    "readOnlyPaths": ["test/format.test.js"],
    "maxTurns": 8,
    "maxCompletionTokens": 1024,
    "maxSourceBytes": 65536
  },
  "fallbackModel": "provider/strong-model",
  "expectedTests": 4,
  "verifierModule": "./verify.mjs",
  "budget": {"trialBudgetMicros": 1000000, "campaignBudgetMicros": 1000000, "priorCostMicros": 0},
  "options": {"maxCompletionTokens": 4096, "deadlineMs": 300000}
}
```

Use the actual source revision for `baseCommit` and keep the issue text aligned
with `instruction`. Only the issue allowlist reaches discovery; unrelated
evaluation fields are not forwarded. Discovery can list, search and read the
supplied files, then select at most eight editable files and twelve read-only
context files. Mark tests and other protected inputs in `readOnlyPaths`.
The CLI does not walk directories automatically or expose files outside the
supplied inventory. Discovered scope is bounded and may still be incomplete.

The candidate inventory supports up to 10,000 files, 512 KiB per file and 128 MiB
total. The configuration file can be up to 1 MiB in discovery mode. The verified
handoff must fit `maxSourceBytes` (default 64 KiB); selected editable files remain
complete, while read-only context uses selected windows by default. Set
`readOnlyContext` to `"full"` to request complete read-only files. Other optional
discovery bounds are `maxPromptBytes`, `maxResultBytes`, `maxSelectedBytes` and
`deadlineMs`; `reasoningEffort` defaults to `"low"`. Read results fit their byte
limit, and each call reports its remaining discovery-call budget.

The CLI also fits read pages to the remaining `maxPromptBytes` transcript
budget, leaving space for later calls and the final selection. It retains the
task and earlier messages; it does not discard history or increase the prompt
limit. Returned `endLine` and `nextLine` values describe the actual page. Set
`discovery.fitTranscriptBudget` to `false` to retain the earlier fixed result
size behavior. Large actions or repeated invalid requests can still exhaust a
bounded run.

Set `discovery.caseSensitiveSearch` to `false` for case-insensitive literal searches
(the default is `true`). Source text and line coordinates remain unchanged.
Set `discovery.splitSelectionWindows` to `true` to split explicit selection ranges
longer than 400 lines into adjacent windows. Read requests retain their limits,
and the selection still must fit the per-file window count and byte limits.
This is opt-in and does not spend an additional discovery call.

Discovery, repair, fallback and any mentor share one ledger and one
`trialBudgetMicros` limit for the whole job. Earlier settled costs and unresolved
reservations reduce the allowance available to later stages. The result cost
includes discovery exactly once, with `discoveryCostMicros` also reported
separately. `discovery.json` records selection hashes, usage and handoff bindings,
without raw source or model transcripts. Failed discovery prevents repair;
unknown usage retains its reservation. There is no automatic resume or retry.
The overall `options.deadlineMs` covers discovery and later stages; discovery
also has its own stage deadline. A source or request limit failure stops the run
rather than silently shrinking the task.

The discovery model needs an ordinary chat route with JSON-object output.
With `nativeMessages: true`, Anthropic models can serve as workers or later
repair roles, but cannot serve as the discovery model. Their effective effort
must be `"low"`, `"medium"`, `"high"` or `null`; incompatible native settings are
rejected before discovery makes any call.

The CLI reads each selected chat endpoint's output-limit field and bounds from
the scoped catalog when declared. A conflicting override fails during setup.
Before dispatch, pricing checks the serialized field and requested token limit
against the selected endpoint. Older catalogs can omit the limit. For an exact bundled provider and chat endpoint, the client then uses the bundled wire field and bounds. The live catalog still determines eligibility and tariffs. If both sources omit a limit, use
`outputTokenFields` for models that require a different field. For example, `"outputTokenFields": {"mistral/mistral-small-2603": "max_tokens"}`
keeps that model's calls on `max_tokens` while OpenAI calls retain the default
`max_completion_tokens`. Each key must name a model selected by the job, and each
value must be one of those two field names. The setting applies to discovery,
workers, repairs, fallback and mentor calls for that model. Native Anthropic
Messages models already use their native limit field and cannot have an override.
All calls still share the job ledger; request-size checks and hashes use the actual
serialized field name.

Set a reasoning-effort option to `null` to omit it from the upstream request.
For chat completions, an explicit effort must match the selected model’s advertised values when the catalog lists them. An unsupported effort rejects the worker group before any calls are reserved or sent.
This applies to `options.reasoningEffort`, per-worker `reasoningEffort`,
`workerRepairReasoningEffort`, and the mentor's `reasoningEffort` and
`workerReasoningEffort`. It allows models that do not accept a reasoning setting
to use the same caller. An omitted configuration key keeps the existing default
or inheritance; the string `"none"` is still sent as an explicit value. A null
repair override removes an inherited value. On the native Messages route, null
also omits the translated output effort. Omission lets the provider choose its
default; it does not promise disabled reasoning.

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
- `failure.json`: a redacted failure status for interrupted or incomplete runs. It is written after outstanding model calls and verifier work settle. A receipt rejected by the scoped verifier contract adds `reason: "gateway_verification_incomplete"`. For example, `runtime-failed` requires `compilerPassed: true`. Report a syntax error as `compile-failed` with zero assertions. Inspect the existing ledger before retrying a job.

For a truncated worker response, the attempt’s `gateway.truncation` in `ledger.json` records the requested `maxCompletionTokens` and provider-reported `completionTokens`. When the provider reports a reasoning-token count, `reasoningTokens` shows how much of the output budget it consumed. A missing count means the provider did not supply that breakdown.

Standard output is a compact cost/pass summary. Exit status is nonzero for failure, interruption or a final rejected artifact. SIGINT and SIGTERM cancel work and wait for accounting and active verification; an uncooperative verifier can delay exit. The caller does not retry an existing directory, resume uncertain calls, apply files or reconcile provider invoices. Review the artifact and check its source digests before applying it. For a later campaign run, supply an updated `priorCostMicros`; this local ledger does not discover other clients' spending.

## Successive worker repairs

Set `options.maxWorkerRepairRounds` to an integer from 1 through 3 to allow
fresh verification feedback to guide another repair round. The default is 1.
`maxWorkerRepairs` limits workers selected within each round; it does not set
the number of rounds.

For example, combine `maxWorkerRepairRounds: 2`, `maxWorkerRepairs: 1`,
`workerRepairSource: "candidate"`, `repairWorkerOnCompileFailure: true` and
`requireCompilerVerification: true` to allow two compiler-guided rounds on the
current candidate, selecting at most one worker per round.

The verifier must identify an eligible failed worker. Each round is verified
before another begins, and a passing candidate stops the loop early. Every
request still needs its own budget reservation; allowing another round does
not increase the job's budget. Set `initialOnly: true` to omit the final
whole-task fallback. These options also work with an eligible `resumeFrom`
job; sequential stage jobs do not accept worker-repair options.

## Live gateway qualification

The published caller at `43b54bcb6b0d3fa0758d903bb501445bd5c07935` completed one authenticated run against a deployed ClawRouter gateway. It used two `openai/gpt-6-luna` workers at medium effort, a 512-token completion limit, the same model as an unused fallback, and a catalog fetched with the same service-scoped proxy key. A local verifier parsed the two JSON settings artifacts and checked their exact expected values without executing generated source.

| Observation | Result |
| --- | --- |
| Initial calls / fallback calls | 2 / 0 |
| Verified artifacts | 2 / 2 |
| Original source files | Unchanged |
| Reported input / output tokens | 563 / 164 |
| Catalog-priced model estimate | $0.000139 |
| Preflight maximum for all three permitted calls | $0.006332 |

Captured gateway request hashes matched the frozen request bodies. Both responses had successful HTTP status and matching provider/model identities; their usage repriced to the settled local ledger. The test exercised gateway authentication, ordinary chat transport, file-scoped composition, catalog pricing, persistent accounting and artifact publication.

This is a functional integration result, not a performance or generalization benchmark. Response capture buffered responses and added journal I/O, so its timing cannot establish a latency gain. It did not reconcile provider invoices, qualify arbitrary verifier modules or code repairs, change a deployment, or promote a default Fusion policy. The [repository repair studies](fusion-three-repository-smoke.md) have separate quality and timing evidence.

Private receipts are bound by these SHA-256 identities:

- Frozen request plan: `c50c6b5151540e23199f5f3202402d78895b20d39c83872073696b41c4e98d41`.
- Capture execution plan: `353d3941d2eb3a7b5c29abf243e2e2d49ec997a911a69abd4c76d7355d0bf7a4`.
- Caller result: `2e533e6ab44a7df2f61bf45fe7c0864e3b788f3b8efb5113949cdd2462cdbcd1`.
- Client-side audit: `b6065ed86c77a4982ac8fb3f7382d8f6775555a8b16b06f8bd4f921807fd4d24`.

## Opt in to native Claude workers

Set `"nativeMessages": true` at the job's top level to allow selected
`anthropic/...` models to use the catalog's native Messages endpoint. Other
models continue through ordinary chat. The flag defaults to false. The same
proxy-key catalog must authorize and price every worker, local repair and
fallback model before any request is sent.

For example, a job can assign one file to an OpenAI worker and another to a
Claude worker, while retaining either provider as the whole-task fallback.
One shared ledger reserves the entire group before dispatch and settles each
provider's original usage. The input manifest records both kinds of pricing
pins. Unknown native billing retains its reservation and blocks further calls;
a refusal does not trigger a fallback.

Native workers currently require low, medium or high effort, text-only context
and strict JSON-schema outputs. The CLI's scoped repair messages meet that
shape. Native pricing reserves the full catalog input limit, so allow enough
trial and campaign headroom for every concurrent native worker even when the
expected actual usage is small. This opt-in does not change the default route,
server deployment or verification requirements. Mixed-provider live
compatibility and benchmark quality are separate from the offline CLI tests.

A worker's optional `sourceWindows` array is forwarded to the scoped runner.
For example, `"sourceWindows": [{"startLine": 40, "endLine": 75}]` limits its
editable-source view while retaining original line numbers and full-file
verification. The original files and output artifacts remain complete. See
[source-window semantics](fusion-gateway-scoped-repair.md) before omitting context.

The `options.repairWorkerOnAdmissionFailure` boolean enables one localized
correction for a single complete worker response rejected by edit admission.
It shares the existing one-repair limit with compiler/test repair and remains
disabled by default. See the [runner contract](fusion-gateway-scoped-repair.md).

For TypeScript or another workflow with a separate compiler gate, set
`options.requireCompilerVerification` to `true`. The verifier must then return
explicit compiler evidence alongside its runtime verdict, or a conclusive
`compile-failed` rejection. See the [compiler verification contract](fusion-gateway-scoped-repair.md#separate-compiler-verification).
The CLI does not run a compiler on the verifier's behalf.

For anchored responses, `options.completeLineIndentation` enables completion of
missing leading indentation at the supplied source line. It can be combined
with `options.relocateUniqueSearch`; relocation still requires a unique exact
line-boundary match. Both options are boolean and default to false. A search
that has both a wrong line number and missing indentation is not guessed.

For scoped workers, repairs and fallback calls,
`options.completePartialLineIndentation: true` also completes an exact missing
prefix when the search already includes some indentation. It prepends that
same prefix to the replacement's first line, leaving an empty deletion
unchanged. It requires an exact match at the supplied source line after
completion and does not change internal whitespace. The boolean defaults to
false and requires the default `editFormat: "anchored"`. It does not enable
partial completion in the separate mentor workflow.


For initial scoped workers and their repair/fallback calls,
`options.recoverSearchLabels: true` removes copied `N|` display labels from
searches only when they are consecutive, begin at the declared source line,
and the stripped text exactly matches that position in the frozen source.
Replacement text is unchanged. This boolean defaults to false and cannot be
combined with `editFormat: "line-range"` or `"full-file"`. It does not enable label recovery in
the separate mentor workflow. Ordinary ownership, overlap and verification
checks still apply.

## Optional grounded mentor review

To review a successful repair before accepting its artifact, add a top-level
`mentor` object and enable `options.requireCompilerVerification`. Both mentor
models must be priced in the same catalog before any base worker runs:

```json
{
  "mentor": {
    "model": "provider/reviewer",
    "workerModel": "provider/small-model",
    "maxContextBytes": 32768,
    "maxCompletionTokens": 2048,
    "reasoningEffort": "low",
    "workerReasoningEffort": "medium",
    "maxRepairAttempts": 1
  },
  "options": {"requireCompilerVerification": true}
}
```

This is a review of a passing candidate, separate from the failure-only cheap
cascade. The verifier must attest compiler success and the exact complete test
count again before review and after every revision. A failed initial recheck
stops before spending on review. A failed base repair skips
the mentor. A failed revision withholds the final artifact; it does not restore
the earlier passing candidate.

The mentor receives original/current line windows around every changed region,
with three surrounding lines and candidate digests. Each line is labeled
`lineNumber|content`; findings use those original file line numbers and quote
only the content, without the label. The model returns `path`, `startLine`,
`quote` and `reason`; the adapter derives the end line from the quote before
checking the entire span against the visible candidate. Unchanged files and distant
unchanged lines may be omitted. With no changes, it receives the complete editable
candidate. The CLI also passes configured or discovery-selected `contextFiles`
to the mentor and revision worker as read-only evidence. These files cannot
become finding or edit targets. `result.mentor.contextDigests` records their
content hashes; candidate coverage still describes only editable files. By
default, every finding must quote exact, visible candidate lines. There are
at most four findings; an ungrounded or malformed review is rejected. The full
serialized mentor request, including instructions, schema and provider wire
transformations, must fit
`maxContextBytes` (512–262144, default 32768). Oversized context is rejected before
a mentor call; it is never silently truncated.

Set `mentor.when` to `"failed"` for a verification-first route. The CLI runs the
configured worker bundle and any configured worker repairs, then returns a
passing draft without a mentor call. For a conclusive failure it sends the last
admitted candidate to the mentor and revision worker, using the same ledger.
The ordinary direct fallback is skipped in this mode; its configured model
remains validated. An unadmitted response has no candidate to review and returns
a failure without another call. Incomplete verification and unknown charges
still stop execution.

The default `"passed"` keeps the existing post-success review behavior. Choose
`"failed"` when the verifier is sufficient to accept an initial draft: it removes
discretionary review, so passing tests do not imply the mentor checked untested
requirements. Skipped review is recorded as `reviewStatus: "not-run"` with reason
`"initial-verification-passed"` or `"no-admitted-candidate"`.

Set `mentor.contextMode` to `"prefer-full-after"` to try complete numbered
candidate files, including unchanged editable files, while retaining focused
before-change windows. This can expose distant state used by a small edit.
The default `"changed-regions"` preserves the existing representation. Neither
mode discovers additional dependencies by itself; only the supplied
`contextFiles` accompany the review. Their bytes count toward the full review
and revision request limits, including provider wire transformations. Oversized
reference context is rejected rather than silently removed. When reference
context is present and no separate revision cap is configured, the revision
uses `maxContextBytes` too.

Full-after mode falls back to the existing complete changed-region view if the
source projection, request body or prepared provider wire exceeds the same
`maxContextBytes` limit. If that view also exceeds the cap, review is rejected
without a model call. No source is truncated and no discarded request reserves
budget or dispatches. `result.mentor.context.selection` records `requestedMode`,
`selectedMode` (`"full-after"` or `"changed-regions"`) and, on fallback,
`fallbackReason` (`"context-too-large"`, `"request-too-large"` or
`"wire-too-large"`). Coverage describes the actual supplied files and lines.
This is an opt-in context experiment, not evidence of improved review quality.

Set `mentor.contextMode` to `"full-after-only"` to include all current editable
files without before-change windows. This reduces duplicated source when a
review needs an unchanged dependency added to the editable plan. It never
falls back to changed regions: oversized source, request or provider wire is
rejected before reservation. The receipt records `selectedMode: "full-after-only"`
and complete candidate coverage. It gives the reviewer current contents without
the old versions; use `"prefer-full-after"` when that comparison matters.

Mentor revisions follow `options.editFormat` too. With `"line-range"`, the
revision worker returns current-candidate `startLine`, `endLine` and `replace`
fields instead of copying an exact search anchor. `options.preserveLineBoundaries`
applies to those revisions. The library exposes the same `editFormat` and
`preserveLineBoundaries` options on `runGatewayMentoredRepair`. Omission keeps
anchored revisions; `completeLineIndentation` remains anchored-only. Both formats
retain source digests, path/range validation and complete post-revision checks.
The critic's findings still require quotes from visible candidate lines, subject
to the optional indentation normalization described below.

An empty review skips the revision worker. A rejected review also skips it, but
is explicitly reported as `reviewStatus: "rejected"`, not review success. The
candidate can still have `passed: true`, meaning its compiler/tests passed; an
empty review means only that no defect was found in the visible scope. Inspect
`result.json`'s `mentor.admissions` and `mentor.context` for rejection reasons and
coverage. The stdout summary exposes `reviewStatus` (`not-run`, `empty`,
`rejected` or `findings`). By default, provider refusals, transport failures and
unknown charges stop the run rather than becoming rejected reviews.

When a mentor is configured, stdout also includes `mentorSummary`; the same
object is saved at `result.json`'s `mentor.summary`. It reports:

- `reviewCalls`: dispatched reviewer requests, including a retained credit rejection.
- `revisionCalls`: dispatched revision and repair requests.
- `beforePassed` and `afterPassed`: complete verification status immediately
  before and after the mentor stage.
- `artifactChanged`: whether the returned file paths or contents differ from
  the candidate before the mentor stage, or `null` when either artifact is absent.

Context rejection without dispatch counts as zero calls. A revision request can
return unchanged code, and a failed revision can return no artifact. These fields
describe activity and verified outputs; they do not establish a quality or cost
gain over another policy.

Grounded findings authorize one revision and at most one further
public-check repair (`maxRepairAttempts` is 0 or 1, default 1). Both use the current
candidate and the same persistent budget ledger. `mentor.costMicros` and the
top-level cost include base repair cost exactly once. Completion limits and
reasoning efforts above apply only to mentor-stage calls; its deadline uses the
configured `options.deadlineMs` afresh, defaulting to five minutes. Existing jobs
without `mentor` keep their current behavior. This option has offline integration
coverage; no live quality or cost improvement is claimed by these tests.


For complete-file revisions, the further repair keeps the original reviewed-file
scope but uses the latest file contents and public verification feedback. Earlier
findings are included only as path/reason background; stale quotes and line
numbers are omitted. The initial review still requires exact grounded quotes.
Anchored and windowed revisions retain their current-source grounding checks.
The repair still needs its own budget reservation and must pass the complete
compiler/test checks before output is accepted.


### Critic quote indentation

`mentor.normalizeFindingIndentation: true` optionally accepts a critic quote
whose leading spaces or tabs differ from the candidate. Every other character
must match at the declared file and line range inside the visible review window.
The revision receives the exact candidate text, and the review admission records
`normalizedQuotes`. This does not relocate findings, accept partial lines, or
change internal/trailing whitespace. The default remains exact quote matching.

Use this only to recover formatting errors in otherwise grounded findings.
Compiler and test verification still decide whether the resulting repair passes.

Programmatic callers can use [repository review context](fusion-review-context.md)
to run a separate, metered read-only discovery stage against a current candidate.


Set `mentor.retainVerifiedOnCreditError: true` to keep the verified base repair
if the reviewer's first request receives a classified HTTP 400 insufficient-credit
error. The CLI returns `reviewStatus: "unavailable"`, `budgetBlocked: true`, and
`unknownCostMicros`. Its result records reason `reviewer-insufficient-credit`.
The reviewer did not approve the artifact. All unknown charges remain reserved;
no retry or further call on the blocked ledger is authorized. Failed initial
verification, revision failures, cancellation and other provider errors still
stop the run. The option defaults to `false`.

`mentor.relocateUniqueFindingQuotes: true` can recover an incorrect critic line
number when its exact quote uniquely matches complete source lines inside the
already displayed review window. It defaults to `false`. Duplicate matches,
partial lines, changed text and hidden source remain rejected. Corrected
locations are sent to the revision worker and counted in the mentor admission's
`relocatedQuotes`; later stale revision findings are not relocated.


## Keep a failed initial draft

Set `options.initialOnly` to `true` to stop before the final fallback model. This
works with scoped workers or `initialStrategy: "joint"`. Configured worker-repair
attempts still run; the option disables the final fallback rather than those
attempts. The default remains `false`.

```json
{
  "options": {
    "initialOnly": true
  }
}
```

For an unsuccessful run with a complete evaluated candidate, `result.json` keeps
its files and verification receipt in `failedCandidate`, alongside the original
`sourceDigests`. The summary reports `failedCandidateRetained: true`. The run
still reports `passed: false` and leaves `files: null`; the retained candidate
has not been accepted. Source files are never overwritten.

Partial responses alone are not retained. With
`verifyCompletedWorkersOnTruncation: true`, completed worker edits can be combined
with unchanged files for a truncated peer. If that complete candidate is checked
and rejected, it can be retained; its verification receipt lists
`omittedWorkerIds`.

Provider costs remain in `ledger.json`, and unknown charges keep the ledger
blocked. Passing runs return their ordinary accepted files and report
`failedCandidateRetained: false`.

This option is not supported with discovery or mentor workflows. `fallbackModel`
remains required by the job configuration and catalog validation, even though
its final fallback request is not sent.
