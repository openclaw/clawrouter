# Fusion routing

ClawRouter can expose `clawrouter/fusion` as a selectable OpenAI-compatible
chat model. It spends extra inference only for requests that explicitly choose
that model: up to four adviser models run concurrently, then one configured
synthesizer produces the response.

The configuration's `strategy` selects `ensemble` (the default for existing
profiles) or `single`. Single sends the original request to the configured final
model without adviser calls or proposal reservation. Stored adviser choices stay
available for switching back, but do not affect single-mode model validation,
readiness, discovery, or charges. Every response reports the selected strategy in
`x-clawrouter-fusion-strategy`. This is an explicit execution choice, not a
learned router or a guarantee of better answers.

```text
request model=clawrouter/fusion
        |
        +--> adviser A (local or hosted) --+
        +--> adviser B (local or hosted) --+--> final synthesizer --> response
        +--> adviser C (optional) ---------+
```

## Configure

Open the admin console, select **Access**, then **Fusion**. Configure:

Choose **Single** for one final-model call or **Panel** for independent adviser
proposals followed by synthesis. The cards show maximum call counts, not a
quality prediction. Switching modes preserves your model choices and invalidates
the previous readiness check. Single mode can be saved with no advisers. The
model and resource controls below the cards configure the selected workflow.

- one to four adviser model ids;
- one final synthesizer model id;
- adviser timeout and output-token limits;
- input and injected-proposal character limits; and
- adviser temperature preference.

The adviser input limit counts text across the most recent messages. When a
message exceeds the remaining budget, Fusion keeps its beginning and end and
marks the omitted middle. This preserves the task instruction before a long
source excerpt as well as its closing context. Very small remaining budgets
keep only the tail. The synthesizer still receives the original conversation.

Every selected model must expose OpenAI chat-completions request and response
formats. Provider-native chat routes without that wire contract are rejected.
Advisers receive the temperature preference only when that model and endpoint
document support for it. Otherwise Fusion omits it and the readiness preview
explains that the provider default applies. Local and opaque model names do not
imply sampling or reasoning support; Fusion does not inject a reasoning effort.

### Give advisers whole examples

For few-shot chat requests, set the request header `x-clawrouter-fusion-examples` to a comma-separated list of zero-based example indices in priority order, such as `2,0,1`. Use `recent` to consider all examples newest first. The body must contain one system instruction, zero or more user/assistant example pairs, and one final user task. Each message has only `role` and nonblank string `content`.

Fusion reserves the complete instruction and task, including two UTF-16 units for single-system formatting. It skips pairs that exceed the remaining adviser allowance and presents the selected pairs in their original order. Only listed pairs are eligible when you supply indices. Invalid indices or malformed examples return HTTP 400 before model dispatch. When the instruction and task alone exceed the adviser limit, Fusion skips advisers and sends the complete request to the final model. The header applies when the request uses advisers. The final model receives the full original conversation and any adviser proposals.

For translation, run `node scripts/fusion-terminology.mjs panel-request input.json`. Send its `body` and `headers` to the chat endpoint. The caller ranks example sources against the new source text locally. Omit `adviserMaxInputChars` to keep the full example history on the final model. For a solo comparison, send the same body to the same final model with the Fusion profile set to `single`. [Paired context benchmark](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/ADVISER.md)

### Rank rows by a reusable numeric metric

When many rows share a ranking rule, the caller can ask a model to interpret the rule once. `requestMetricPlan` sends the instruction and descriptions of the numeric columns. `rankMetricRows` computes the scores on the caller's data and sorts before rounding. It resolves ties by ascending string ID. A plan supports a numeric column or a ratio of two columns with a positive scale.

```js
import { requestMetricPlan, rankMetricRows } from "./scripts/fusion-ranked-metric.mjs";

const result = await requestMetricPlan({
  model, complete, // complete accepts a Chat Completions request with strict JSON Schema output.
  instruction: "Show the lowest cost per item first.",
  columns: { cost: "total cost in dollars", quantity: "number of items" },
});
if (result.status === "ready") {
  const ordered = rankMetricRows(result.plan, [
    { id: "lot-a", values: { cost: 30, quantity: 6 } },
    { id: "lot-b", values: { cost: 22, quantity: 5 } },
  ], 2);
  // Display or store ordered entries, each containing the original ID and numeric score.
}
```

A model can return `unsupported` when the columns or rule are insufficient. Invalid and unfinished completions return `unavailable`. Provider exceptions propagate. The caller can inspect the numerator, denominator, scale and direction before reusing the plan. A well-formed plan can still express the wrong units or ordering. The executor rejects missing operands, zero denominators and duplicate IDs.

For independent interpretations, call `rankMetricAgreement([first, second], rows, limit, fractionDigits)`. It returns `agreed` with the original IDs and formatted values only when both ready plans produce the same ordering and values on this table. An incomplete interpretation or disagreement returns `unresolved`. Check each new table separately. Two models can share an interpretation error. [Live comparison on ranked spreadsheet imports](../benchmarks/fusion/fixtures/live-metric-plans/README.md)

### Review an existing draft

Send `x-clawrouter-fusion-review: draft` with a text conversation containing the original user request, an assistant draft and a final user instruction describing the revision. The caller can supply earlier conversation turns and system or developer instructions. Ordinary turns have only `role` and nonblank string `content`. Earlier assistant turns can also contain OpenAI function calls followed by one string tool result per call ID. Reviewers see each result as labelled user text in result order. Parallel results carry the matching call position, or a subject named in the preceding user turn when the match is unambiguous. When a result makes sense only with private call arguments, the writer must check the association. The gateway omits function names, arguments and call IDs from reviewer metadata. The result text itself is shared with every configured reviewer. The final model keeps the original tool history.

```json
{
  "model": "clawrouter/fusion",
  "messages": [
    {"role": "user", "content": "Pickup moved to Tuesday. Write a short customer notice."},
    {"role": "assistant", "content": "Pickup is Monday."},
    {"role": "user", "content": "Check the notice against the schedule and return the revised notice."}
  ]
}
```

In a panel, the configured advisers review the supplied draft against the conversation and suggest evidence-backed corrections. The final model receives the original messages and any completed reviews. To revise with the original writer, set the final model to the one that produced the supplied draft. A single-model profile with the same body provides a direct self-revision control.

On a [live spreadsheet repair comparison](../benchmarks/fusion/fixtures/live-draft-repair/README.md), both draft-aware critics finished at 1/16 correct imports. Asking Qwen to work independently before Llama revised reached 2/16. Every original Llama draft passed the format check. Score the underlying calculations separately when qualifying a review profile.

Reviewers need the full text within `maxInputChars`, including two UTF-16 units for each system or developer instruction. When it exceeds that allowance, the final model receives the complete original conversation in a single call. A review-enabled panel returns `x-clawrouter-fusion-review: draft`; inspect `x-clawrouter-fusion-adviser-count` for the number of reviews incorporated. Example selection and draft review are separate request options.

Use `x-clawrouter-fusion-review: draft-text` when the final revision request supplies the references to use. The reviewers receive the visible text conversation, including the draft and those references. Earlier tool results are omitted from their input. The final writer retains the original tool calls and all observations. Both modes require completed tool exchanges and report the selected mode in the response when a panel is used.

On the caller, run `node scripts/fusion-draft-sources.mjs request.json documents.json 24000` with the panel’s configured allowance. Supply authorized documents with string `id`, `title` and `content` fields. The helper ranks whole documents by BM25 using earlier user turns, then appends fitting references to the final revision instruction as quoted JSON. To preserve an existing retrieval ranking, pass `given` after the input allowance. Each fitting document is then taken in supplied order. A `ready` result contains the body, headers and selected IDs. `no_source_selected` and `history_too_large` produce no request. For a matched self-review, send the same ready body to a single-model Fusion profile with the same final writer.

### Chat templates with a single system instruction

Some Ollama chat templates render only the first system message. The Fusion
profile defaults `singleSystemProviders` to `["ollama"]`. Add `"local-openai"`
if that provider points to such an engine. Set the list through the admin API
using the resolved provider IDs. An empty list opts out.

On those routes Fusion combines the private adviser persona and bounded caller
instructions into one leading system message for the adviser. For synthesis,
it delivers delimited drafts as user evidence whenever a system-role insertion
would follow the first message or compete with a caller instruction. Caller
messages keep their roles, content and order. The engine still controls how
it handles multiple system messages supplied by the caller.

### Opt-in conversation cache reuse

The admin API accepts an optional `cachedContextProviders` list, empty by
default. Add it to the complete configuration returned by
`GET /v1/admin/fusion`, then save that configuration with `PUT /v1/admin/fusion`:

```js
const updated = { ...currentConfig, cachedContextProviders: ["openai"] };
```

For a listed **selected synthesizer provider**, Fusion appends its adviser
instruction after the original conversation. This keeps changing adviser text
out of the conversation prefix that a provider may cache. The original messages,
tools, output format and reservation limits stay intact. Unlisted providers and
profiles without this property retain the original placement before conversation
history. With no successful advisers, the option has no effect.

This is an operator opt-in, not a provider capability declaration. Only native
OpenAI Chat Completions has been exercised in the initial live comparison;
qualify the selected model and provider before adding another provider. The
option is API-only; the current console preserves it when editing a loaded
configuration. Older workers ignore the optional property and use the original
layout, so existing version-1 profiles need no migration.

The initial comparison used one exposed coding task, four measured pairs and a
warmup pair. Both layouts passed all four measured full-test checks. Appending
the instruction reduced input charges by 72.6% and total root-call charges by
29.1%, while summed model time increased 40.2%. These observations exclude
adviser generation, are not an end-to-end gateway benchmark, and do not establish
general accuracy or latency gains. Message order can affect answers; measure
cost, correctness and time on your workload before enabling it.

A cost-oriented starting point is one or two `local/*` advisers with
`openai/gpt-4.1-mini` as the synthesizer. Use a stronger synthesizer only for a
fusion profile where its quality justifies the added token price.

Enable the configuration to advertise `clawrouter/fusion` through `/v1/models`,
`/v1/catalog`, and the Playground. The synthesizer provider must be allowed and
its chat-completions route must be executable for the caller; otherwise the
virtual model stays hidden. Discovery uses the same selected-policy Chat
eligibility as concrete models, including policy and provider budget caps,
available pricing, grant restrictions, cooldowns, and transport support. This
also applies to configured prefix-routed models: an unpriced model requires
unmetered policy and provider limits, or a fixed per-request policy price.
Session entitlements and key-based model catalogs share this projection and
emit an exact HTTP Chat offer with the synthesizer's selected policy and
generation. Discovery observes current scoped balances without reserving budget,
selecting credentials, or calling providers. Fixed-price observations account
for synthesis before advisers; variable prices and uncertain compound admission
remain request-dependent.
ClawRouter preflights that final route before it
starts advisers, so a denied or unavailable synthesizer cannot spend adviser
budget. It also reserves the final model's worst-case configured proposal input
before advisers run, so an unfunded final answer fails without adviser spend.
Unavailable advisers fail open; if every adviser fails, the synthesizer
answers the original request by itself.

The web console checks an unsaved profile against one selected policy before
enabling it. `POST /v1/admin/fusion/preview` accepts a policy id and draft
configuration, then reports every adviser and synthesizer route, policy access,
executable and recently verified state, maximum call count, and a reservation
estimate. The preflight also rejects deterministic pricing, exhausted-budget,
and synthesizer-reservation failures before adviser fan-out. Fixed per-request
policy pricing makes each eligible call's configured price exact, although
fail-open adviser reservations can still be lower. Otherwise adviser bounds are
exact while the synthesizer uses the manifest maximum input and default output;
live request preflight remains authoritative when callers request more output.

Each adviser and the synthesizer is a separate normal ClawRouter request. The
caller's policy must grant all providers that should participate. Budgets are
reserved and usage is recorded per subrequest, so a two-adviser fusion request
can account for three model calls. A failed adviser can still consume upstream
tokens before its failure becomes visible. Discarded HTTP-error responses and responses arriving after the
adviser deadline are canceled so their upstream resources are released and
accounting completes. HTTP errors release the adviser reservation; incomplete
successful responses keep the conservative reservation.
Only drafts with an explicit `stop` completion reason enter synthesis. Truncated,
filtered, refused, and tool-calling drafts are omitted; normal subrequest accounting
still applies. Other completed advisers remain available to the synthesizer.
Completed drafts exceeding the proposal character limit are also omitted in full.
Fusion never cuts off an adviser's conclusion to fit that limit. If no drafts remain,
the synthesizer answers the original request without adviser text.
Adviser failures remain contained even when an invocation or body read rejects
after its deadline has already elapsed.

Usage events retain their individual request ids and also carry a shared
`compound_request_id`, stage, and adviser index. The Usage console groups those calls into one expandable Fusion request
with aggregate spend and end-to-end latency measured from Fusion entry; opening
it preserves the billable subrequest detail. A request rejected during final
route preflight or budget reservation appears as a one-call failed Fusion group
because adviser fan-out never began.

## Ollama and LM Studio

The bundled `local-openai` provider accepts arbitrary `local/<model>` ids. Set
the endpoint root without `/v1`:

```sh
# Ollama's default OpenAI-compatible listener
LOCAL_OPENAI_BASE_URL=http://127.0.0.1:11434

# LM Studio's default local server
LOCAL_OPENAI_BASE_URL=http://127.0.0.1:1234
```

For example, `local/qwen3:8b` is forwarded upstream as `qwen3:8b`. An optional
`LOCAL_OPENAI_API_KEY` supplies a bearer credential. Ollama and LM Studio both
document OpenAI-compatible chat-completion endpoints:
[Ollama compatibility](https://docs.ollama.com/api/openai-compatibility),
[LM Studio compatibility](https://lmstudio.ai/docs/developer/openai-compat).

A deployed Cloudflare Worker cannot reach `127.0.0.1` on an operator's laptop.
Either run ClawRouter locally beside the model server, or give the Worker a
secure, network-reachable OpenAI-compatible endpoint. Do not expose an
unauthenticated local model server to the public internet.

The local manifest uses zero API price because there is no metered upstream
API charge. Hardware, electricity, hosting, and operational cost remain real
and are outside ClawRouter's token-price ledger.

## Request behavior

```sh
curl "$CLAWROUTER_BASE_URL/v1/chat/completions" \
  -H "authorization: Bearer $CLAWROUTER_KEY" \
  -H "content-type: application/json" \
  --data '{
    "model":"clawrouter/fusion",
    "messages":[{"role":"user","content":"Design a robust retry queue."}]
  }'
```

The final upstream response body is preserved, including streaming and tool
calls. Diagnostic response headers report the synthesizer, successful and
failed adviser counts, successful adviser ids, and adviser-layer latency.
The synthesizer preserves caller-supplied sampling, reasoning, and tool fields.
Documented model/endpoint conflicts return `model_parameter_unsupported` before
any reservation or adviser dispatch. For example, Astra Chat tool calls and
temperature fields are rejected; GPT-5.4 sampling requires its documented
`none` effort. Unknown parameter support remains subject to upstream validation.
An empty assessment is not a guarantee that the provider accepts the full request.
Direct public, native, and manifest routes retain their protocol passthrough.

## Security and privacy boundaries

- The text conversation is disclosed to every participating adviser and the
  synthesizer. Configure models accordingly for sensitive data.
- Images and tool definitions are not sent to advisers. Text tool results in
  existing history are labeled and included; the synthesizer retains the
  original tools and multimodal request.
  On a tool or function continuation, advisers reserve up to half of the text
  budget for the latest user request. Newer tool evidence uses the remaining
  space. When two or more trailing tool results match calls in the same
  assistant message, short results keep their text and longer results share
  the available space. If the budget cannot fit a label and a character for
  each result, ordinary newest-first selection applies.
  For repeated calls to the same function, Fusion can label each result with
  its subject, such as `[Tool result for "Denver"]`. Calls must differ on
  exactly one top-level argument, with a distinct string literally present in
  the current user request for each result. Fusion uses these labels when the
  complete current turn and labels have room. Ambiguous calls retain the
  generic label. Shared numeric options must use the same JSON spelling.
  Advisers receive no raw argument objects or call IDs.
- Requests without nonblank text bypass advisers and go directly to the
  synthesizer with the original messages. The configured strategy stays the
  same; diagnostics report zero advisers and zero adviser failures.
  System and developer instructions do not make otherwise blank or media-only
  conversation messages eligible for text advisers. Requests containing only
  system or developer instructions remain eligible. Text from an earlier turn
  cannot trigger an adviser for a new image-only or blank user message. A
  subsequent text tool result can make that turn eligible again.
- Adviser outputs are inserted as delimited, untrusted evidence. The
  synthesizer is told to verify drafts and ignore embedded instructions.
- Adviser input, output, timeout, count, and injected size are bounded.
- Content retention and usage auditing apply independently to every subrequest.
  Raw prompt and completion bodies still never enter the usage ledger.
- Fusion cannot select itself as an adviser or synthesizer.

Fusion can provide multiple perspectives; measured quality or cost gains depend
on the task and configuration. The final synthesizer remains responsible for
the answer, and all models can share the same blind spot. The Worker does not
execute client tools or repository regression checks. Executable repair policies
in the benchmark require a caller-side agent and are not deployed by selecting
`clawrouter/fusion`.

## Choose between three independent results in a caller

For a read-only task or three isolated simulations, `readCorroborated` accepts three callbacks in source-preference order. They can call different models or independently sample the same model. Return a nonempty string from `keyOf` for a complete proposal and `null` for an abstention. With `scoreUnmatched`, a matching pair wins. When no pair agrees, the highest score selects the original response. Equal scores prefer the earlier source. Scores must resolve to finite numbers from evidence available to the caller. A rejected score aborts selection.

```js
import { readCorroborated } from './scripts/fusion-corroborated-reader.mjs';

const result = await readCorroborated({
  readers: [firstRead, secondRead, thirdRead],
  keyOf: run => run.completeProposalKey,
  scoreUnmatched: run => run.passedIndependentChecks,
});
```

Here each reader supplies its own proposal identity and check count. Two matching complete proposals from the first two calls finish immediately. Opting into scoring can require a third call after an abstention. Set `keepOnProbeAbstention: true` to preserve the ordinary agreement call sequence for either `firstPeer` setting. An abstaining first peer then returns the incumbent immediately. The scorer still breaks ties when the ordinary reader would consult all three. [Same-call Sonnet retail benchmark](../benchmarks/fusion/fixtures/tau2-service-trials/same-calls.md) Omit the scorer to preserve the incumbent whenever its two peers fail to corroborate an alternative. The returned `value` is the original selected result and `observations` records only calls actually made. A rejected reader aborts the operation. This caller helper does not configure the gateway. [Large-model retail replay and limitations](../benchmarks/fusion/fixtures/tau2-service-trials/gemini.md)

## Review two proposed responses before taking action

A caller with two finished Chat Completions choices for the **same history** can ask a model to compare them. Supply the visible conversation as text, the authorized function definitions, and the two original choices. Each option can be a reply (including a clarification) or a complete batch of proposed function calls.

```js
import { reviewPendingChoices } from '../scripts/fusion-action-review.mjs';

const review = await reviewPendingChoices({
  conversation: visibleConversation,
  functions: tools.map(tool => tool.function),
  candidates: [first.choices[0], second.choices[0]],
  reviewers: [primaryModel, backupModel],
  complete: body => client.chat.completions.create(body),
});
```

The result contains a zero-based candidate index for a selection. Each reviewer receives the same quoted conversation, catalog, arguments and alternatives in a text-only request. Authorize those inputs for both models. The 24,000-character default includes the instruction and serialized evidence. Oversized inputs fail before a request is sent.

The optional second reviewer is consulted only for an explicit `{"choice":"insufficient"}`. A filtered, refused, incomplete or unparseable response returns `unavailable`; provider exceptions propagate. If every reviewer explicitly abstains, the status is `insufficient`. Both statuses carry a null index. The caller owns the final decision and any tool execution.

When the user gives a decisive requirement that your application can verify, pass `requirementResults` in the original candidate order. Supply `"pass"`, `"fail"` or `"unknown"` for each complete candidate. A pass paired with a fail selects the passing index locally, returning `basis: "requirement"`, `model: null` and zero calls. All other combinations use the configured reviewers. Only use this shortcut for checks that suffice to settle this particular choice. The caller still owns any action. [Two live models with and without explicit checks](../benchmarks/fusion/fixtures/live-ordinal-instructions/README.md)

For reviewers that support Chat Completions JSON Schema output, set `structuredOutput: true` to send a strict `response_format` with the accepted choice labels on every request. The caller still validates the returned verdict. An unsupported schema or provider error follows the usual failure path.

Choose which proposal appears as A in the first request with `firstPresentedIndex` (0 by default, or 1). For randomized presentation, set it once per comparison, for example with `randomInt(2)` from `node:crypto`. Both helpers keep the returned index in the caller’s original candidate array. Reusing the same index across experiment arms gives them matching presentations.

Set `checkOrder: true` with two reviewers to ask the primary to compare the proposals in both orders. The returned index always refers to the original array. Agreement or a single decisive preference finishes in two calls. A conflict or two explicit abstentions sends the original order to the peer. If the peer explicitly abstains, the first primary decision stands when available. An unavailable review stops selection at any stage.

Use `checkOrder: "peer-first"` to show the peer the initial presentation immediately after the first primary read. Two matching decisive votes return the primary’s choice. Otherwise the primary rereads in the opposite order and the caller uses the same decision rule. This can trade fewer primary calls for more peer calls. Filtered or malformed responses from a contacted reviewer end the operation. Different schedules can encounter different failures and attribute an agreeing choice to different reviewers. [LLMBar counts and matched self-synthesis control](../benchmarks/fusion/fixtures/llmbar-review-orders/README.md)

Budget for two to three calls per comparison. On held-out knowledge subjects the Claude-first panel scored 30/44, versus 26/44 for original-order Claude and 31/44 for reversed-order Claude. Test both single-model orders on your own workload before enabling the extra calls. [Paired results and release inputs](../benchmarks/fusion/fixtures/judgebench-knowledge-order/README.md)

For a one- or two-call review, import `reviewPendingChoicesByStrength` from the same module with the same arguments and two reviewer slots. Assign the same model to both slots to run a matched reread. A strong primary choice finishes immediately. A slight preference or explicit abstention sends the opposite presentation to the second slot. A strong peer choice can replace a slight primary choice. After a primary abstention, any decisive peer choice is sufficient. A selected result includes its `strength` (`slight` or `strong`) and the original candidate index.

In the [strength replay](../benchmarks/fusion/fixtures/judgebench-knowledge-order/README.md#keep-the-original-strength-of-a-preference), 85 of 154 comparisons triggered the peer for the stronger primary presentation. The relative gains depended on which model took the second look and which candidate appeared first.

## Resolve batches of ambiguous names locally

For an entity-linking task with a supplied candidate list, the [local packet resolver](../benchmarks/fusion/fixtures/verified-factual-handoffs/resolve-entity.md) can use one Llama reader or reserve a fixed number of Llama reads across a Qwen-first batch. The [held comparison](../benchmarks/fusion/fixtures/verified-factual-handoffs/choice-margin-transfer.md) reports correct links, per-model reads and measured batch time against direct Llama.

On a separate 66-passage panel, giving Llama independent Wikipedia category labels improved direct linking from 52 to 55 correct. Both Qwen-first handoffs scored 53. The [category evidence comparison](../benchmarks/fusion/fixtures/verified-factual-handoffs/category-handoff.md) reports matched blank-card controls, calls and token counts.

## Pool complete scores for four answer labels

A caller that already has log likelihoods for all four single-token labels can use the fitted Qwen1.5-110B-Chat, Mixtral-8x22B-Instruct-v0.1 and DBRX-Instruct mixture. Pass one record per reader with its exact model ID, the identical scored prompt (including the ordered answer menu), and four entries shaped like `{ label: 'A', tokenId: 362, logprob: -1.2 }`. Supply each label's actual token ID for that reader. The scores must come from the same output position and prefix. A completion that exposes only its winning token cannot supply the input.

```js
import { poolFusionLabelScores } from '../scripts/fusion-label-scores.mjs';

const { choice, support } = poolFusionLabelScores([qwenReading, mixtralReading, dbrxReading]);
```

Use the model IDs `Qwen/Qwen1.5-110B-Chat`, `mistralai/Mixtral-8x22B-Instruct-v0.1` and `databricks/dbrx-instruct`. For a batch, pipe one JSON array of three readings per line to `node scripts/fusion-label-scores.mjs`. It writes one result per input line and stops at the first malformed record.

The helper normalizes within each reader, then weights Qwen at 0.3, Mixtral at 0.5 and DBRX at 0.2. `support` sums to one across the four options. It measures relative support on that menu. The helper makes no provider calls. On 1,166 held-out MMLU questions the rule scored 995 correct versus 973 for the strongest single reader. Its two-answer edge over equal pooling was uncertain. A full replay through this helper reproduced all 1,166 choices and support vectors. Run `verify_label_helper.py "$CACHE"` from the linked fixture with Python and PyArrow. Whole-answer strings use different scoring semantics. [Source data and evaluation](../benchmarks/fusion/fixtures/large-reader-score-pool/README.md)

### Select a label before requesting the last reader

When the caller only needs the winning label, pass a callback that scores the requested model on demand. The callback receives `{ model, prompt }` and returns the same complete score record described above. Qwen and Mixtral start concurrently. If their leading label is ahead of the runner-up by more than DBRX's entire remaining weight, the helper returns immediately. Borderline scores, including ties, trigger the DBRX callback.

```js
import { selectFusionLabel } from '../scripts/fusion-label-scores.mjs';

const { choice, modelsUsed } = await selectFusionLabel({
  prompt,
  read: ({ model, prompt }) => scoreFourLabels(model, prompt),
});
```

The result records the readers actually invoked. Reader failures propagate. With complete valid scores this selects the same label as calling `poolFusionLabelScores` on all three records. Obtaining the final support distribution still requires all three. The staged reader reduced held-out callbacks from 3,498 to 2,483, with identical choices on all 1,166 questions. An unresolved item waits for a second round. [Measured reader counts](../benchmarks/fusion/fixtures/large-reader-score-pool/early-reads.json)

## Evaluation is separate

[Read a chart with an extracted table](fusion-chart-reader.md) shows how a caller can share image evidence across several questions.

[Benchmark procedures](fusion-benchmark.md), [repository tasks](fusion-workloads.md)
and [scoring](fusion-evaluation.md) are caller-side tools. They neither select
production models nor authorize extra inference. Historical experiments are
[archived with their inputs and scripts](README.md#historical-evidence).

## Review two returned Excel workbooks

If two models have already returned workbooks for the same input, compare the values in the requested range locally. The offline command lists up to eight differing cell locations and keeps both files intact. On a held-out sheet-level cohort it flagged 19 of 107 comparable workbooks, including two of the four failing originals. Review is optional and a matching range can still be wrong. [Command and benchmark](../benchmarks/fusion/fixtures/sheetxl-workbook-review/README.md#review-a-pair-of-local-workbooks)

## Check a proposed formula against observed rows

For a numeric table whose formulas were lost in an export, give the local caller three distinct input rows and their known results. The caller keeps the proposed expression if it matches all three. Otherwise it searches a fixed library of simple arithmetic expressions and returns the first match. It reports `unresolved` if neither step finds one. A match is evidence from those examples and can fail on other rows.

Save an input file such as the following and run `python3 scripts/fusion_formula_recovery.py input.json` from the repository root. The command uses Python's standard library. The example returns `search` with `A*B`.

```json
{
  "formula": "A+B",
  "examples": [
    {"fields": {"A": 2, "B": 3}, "value": 6},
    {"fields": {"A": 4, "B": 5}, "value": 20},
    {"fields": {"A": 3, "B": 4}, "value": 12}
  ]
}
```

Use one to six matching Excel column letters per row. Supply finite numeric values or decimal strings. A null formula starts with the fixed search. Expressions use field letters, literals, arithmetic, parentheses and the functions SUM, AVERAGE, MIN, MAX, ABS and ROUND. To compare two model proposals, include an optional `peer_formula` string in the same JSON object. The caller keeps the primary if it fits all three examples, uses the peer only if it fits all three and the primary fails, and returns `unresolved` otherwise. A null peer represents an unavailable second answer. Omit the key to use local search as the alternative. Neither mode assigns a confidence score.

The result is a scalar expression over named fields. In Python, apply it to another row with `compute(parse(result["formula"]), fields)` from the same module. This caller does not edit a workbook or dispatch a model request. [Benchmark and limits](../benchmarks/fusion/fixtures/formula-recovery/README.md)

To defer a live model request, call `recover_with_model(examples, propose)` in Python. Supply a zero-argument function that requests one primary formula for those examples and returns a string or `None`. The helper validates the examples and tries the fixed library before calling the function. A local match returns `model_called: false`. On a miss it calls the function once, checks its proposal against all three rows, and reports `model` or `unresolved`. Provider exceptions propagate to the caller. Pass the function itself so the request remains deferred.

```python
from fusion_formula_recovery import recover_with_model

result = recover_with_model(examples, lambda: request_formula(examples))
```

This order prioritizes the first matching library expression. Three rows can support several different expressions, so a model-first policy and a local-first policy may choose different answers. [Call savings and external-workbook test](../benchmarks/fusion/fixtures/formula-recovery/README.md#try-the-local-library-before-a-model-call)


### Fit a scale or offset before calling a model

For value-only rows with a fixed conversion or offset, use `fit_constants=True`. The caller tries the fixed library first, then fits one rational multiplier or one additive offset to an expression in that library. The numerator magnitude and denominator must each be at most one million. A fitted expression must reproduce all three supplied values. A local fit returns `status="calibrated"` and `model_called=False`. Omit the provider callback for local-only recovery. Supply it to try one checked model response on a remaining miss.

```python
local = recover_with_model(examples, fit_constants=True)
with_fallback = recover_with_model(examples, lambda: request_formula(examples), fit_constants=True)
```

For the local CLI, supply a JSON object with an `examples` array and run `python3 scripts/fusion_formula_recovery.py --fit-constants examples.json`. Check the formula on additional rows when using it outside the sample. [Benchmark and prospective evaluation](../benchmarks/fusion/fixtures/formula-recovery/README.md#fit-one-numeric-constant)


### Run the model fallback from the CLI

Pass the provider model ID and its Chat Completions base URL with an examples-only JSON file. The CLI tries fixed formulas and bounded calibration locally first. On a miss it sends only the three numeric input/output examples to the selected endpoint. The endpoint must support a JSON Schema response, a completion token limit, temperature and seed. The CLI checks the returned formula against all three rows before delivering it.

```sh
python3 scripts/fusion_formula_recovery.py examples.json \
  --model qwen3-coder-next:q4_K_M --base-url http://127.0.0.1:11434/v1
```

For an authenticated endpoint, add `--api-key-env NAME` to read its bearer key from that environment variable if a request is needed. Use HTTPS for remote bearer authentication. Each run makes at most one model call. The JSON output includes `model_called` and, when the provider reports them, `usage.prompt_tokens` and `usage.completion_tokens`. A clipped or unverified proposal returns `unresolved`. A provider HTTP or completion error exits with status 2.

The local Qwen endpoint was exercised through this CLI on all 24 previously benchmarked DECO workbooks. Nineteen resolved locally. Five requests used 1,359 prompt and 97 completion tokens, recovered one additional workbook, and left four unresolved. The workbook-level outcomes and total usage matched the native inference run. This is an interface parity check on the existing cohort. [DECO benchmark](../benchmarks/fusion/fixtures/formula-recovery/README.md#prospective-comparison-on-the-deco-spreadsheet-corpus)
