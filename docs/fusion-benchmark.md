# Fusion benchmarks

These are opt-in experiments, not production routing rules. See [Fusion routing](fusion-router.md) for the deployed model.

Manually dispatch `Benchmark Fusion` on the reviewed named branch and supply its
full commit SHA as `expected_sha`. The workflow rejects a different checkout.
Select `native` for the existing OpenAI and Anthropic repository test keys, or
`openrouter` for the existing OpenRouter key. Routes never fall back automatically.
It does not deploy or change production configuration.

`package_only` builds and tests a standalone Node runner without accessing keys.
Download `fusion-runner-<sha>` within one day, set `GITHUB_SHA` to that verified
workflow SHA, select the transport and inject credentials into its process.
The bundle includes the actual composition module and frozen dependencies;
no local dependency installation or shared-secret replacement is required.

The runner imports the real Fusion composition module. It compares GPT-6 Luna
alone, GPT-6.1 Sol alone, Claude Sonnet 5.5 alone, and Luna synthesizing independent
Sol and Sonnet proposals. Every pool member has its own baseline. All calls use
medium reasoning and a 4,096-token output cap.
Advisers have a 120-second deadline; individual HTTP requests have a 90-second
deadline. No tools, retries, fallback models or model-generated graders run.

Twenty-four BIG-Bench Hard tasks come from three domains at a pinned dataset commit.
A fixed hash selects eight examples per domain without looking at answers. Each
strategy sees the same tasks. Execution order rotates between cases. Final JSON
answers are scored by exact match against the dataset's answer key. This is a
small public-task pilot: model training contamination is unknown, and one trial
per task cannot establish robust frontier performance or production latency.

The whole-run cost preflight uses conservative input byte bounds, full output
allowances and the largest applicable published input/output price tiers. An
input-byte upper bound rules out long-context tiers only when it is below their
token threshold. A second guard
reserves each call before dispatch and caps total reservations at $5. Set
`prior_reservation_micros` to carry uncertain spend from a previous attempt into
that same ceiling; an unknown charge must not be treated as zero. This is an
application-side bound based on provider pricing and token-limit compliance,
not an account-level spending limit. Missing usage cost, transport uncertainty,
or a reported cost above its reservation stops further calls. Incomplete runs
remain incomplete and must not be compared as if missing pairs scored zero.

Native calls use published standard-tier tariffs and measured token usage,
including reasoning output and cache reads/writes. These are tariff estimates,
not invoice totals. OpenRouter calls require its reported dollar cost. Native
model discovery must succeed before inference, and unsupported usage or service
tiers stop measurement. Pricing sources and the transport are recorded.

Artifacts contain only score records, costs with their measurement basis, timings, call
counts, serving model/provider IDs, configuration and dataset provenance, and
the paired evaluator's report. Prompts, answers, reasoning and credentials are
never written or logged. Atomic checkpoints preserve completed records and
unknown in-flight costs on cancellation; only a completed run is comparable.
Download artifacts before the 14-day retention expires.

This measures the composition algorithm. It does not exercise the gateway's
credential authority, budget ledgers, transport adapters or production traffic.
Those remain separate integration and load-test obligations. Model aliases and
catalog slugs record declared identity, not proof of a provider's hidden weights.

## Original source context

Repair tasks may declare up to four `sourceContext` entries, each with a source
`path` and a unique literal `query`. The harness supplies eight surrounding lines
on each side from the original repository, capped at 24 KB total. Test files and
editable files cannot be context sources. Qualification rejects missing or
ambiguous selectors before inference. This helps workers use actual internal
identifiers instead of guessing them; it grants no additional edit permission.

For example, a pricing task can select `function validateGroqMistralTranscription(`
in `scripts/compile-providers.mjs`. Every comparison arm must receive the same
context. Changing a selector changes the task digest and requires qualification
again. Context is input evidence, not an acceptance test or a known repair.

Tasks that intentionally change an existing test contract may declare
`publicTestFiles`: up to 12 `{path, content}` replacements for declared
`visibleTests`, limited to 256 KB each and 1 MB combined. Every isolated trial
receives these exact test bytes before source reads or checks. Models cannot
edit them. The immutable source image stays unchanged, and the declaration is
part of the task digest. Requalify both the original and reference source after
changing it. Use this to disclose updated regression tests when an old assertion
contradicts the requested behavior; it does not waive reference, preservation,
or final acceptance checks. The original may fail the declared updated tests,
but its test run must complete with a valid failure verdict. The reference must
pass both the public tests and final acceptance. Undeclared tasks still require
their original visible tests to pass.

## Analyze paired repair results

Run `node scripts/fusion-pair-analysis.mjs <pair.json>` on a complete native
repair comparison. It checks that each qualified task has every arm and that
row costs and call counts reconcile with settled attempts. Incomplete runs,
unknown charges and duplicate or missing outcomes are rejected.

New test receipts include up to 128 SHA-256 fingerprints of failing TAP label
paths, with a truncation flag. Compare them with qualification receipts to help
distinguish an existing failure from a new regression. The fingerprints retain
no test titles, source or error text. They identify reported label paths, not
authenticated tests, and do not alter acceptance or replace test-count checks.
Older receipts without fingerprints remain readable.

If final acceptance returns an incomplete receipt, the pair checkpoint retains
that receipt and the completed agent diagnostics, including the patch digest.
It excludes generated source. The trial keeps an error status and zero score,
and the campaign stops before another paid arm. An incomplete receipt cannot
establish a quality or cost comparison.

The summary reports per-task wins and losses against each fixed control, total
cost, and the number of extra repairs available from choosing correctly between
the controls. It also compares the candidate with a task-independent random
mixture of the two controls at the candidate's observed cost, when that cost is
inside the control range. This mixture is a computed expectation from the
control observations, not an additional executed benchmark.

Equal aggregate scores can conceal regressions on different tasks. The reported
cost-saving flag therefore requires no lost strong-model repair. These are
observations from the supplied run, not statistical significance, a signed
attestation, or approval to change production routing. Prior campaign expenses
remain in the spending ledger but are excluded from per-arm comparisons.

Pass two or more report paths in execution order to analyze repeated blocks:
`node scripts/fusion-pair-analysis.mjs <block-a.json> <block-b.json>`.
Every block must be complete and settled, use the same source, task and
qualification digests, model pins, settings and receipts, and continue the
previous block's spending ledger. Duplicate reports and missing elapsed times
are rejected. The output distinguishes distinct tasks from repeated attempts,
sums costs and elapsed times, and reports false accepts and cheap-model dominance.
It also reports which candidate attempts actually used both models. An observed
win from a cheap-only or strong-only candidate is another sample from that model,
not evidence of model mixing. Even mixed-model wins need matched retry controls
before attributing a benefit to collaboration.

The repeat summary applies a fixed exploratory screen: at least 75% solved,
no lost strong-control attempt, at least 20% savings, at most twice strong-control
elapsed time, and at least one rescue beyond cheap-only. All conditions must
pass. Successful candidate attempts must use both models across the cohort,
and at least one rescue beyond the cheap control must use the strong model.
The models can serve different tasks; every task need not call both. Extra
single-model samples and model calls confined to failures do not meet these
conditions. Observed use does not prove that a model caused an improvement.
This screen does not establish significance or authorize production changes;
it also cannot detect experiments omitted from the supplied report list.

## Replaying recorded repair feedback

An isolated Node process can emit the same EventSource experimental warning
with a different process ID during replay. `reconcileRecordedRepairRequest`
permits only that ID to differ in the exact warning line inside a repair
message's `acceptance.feedback`. It compares the complete request and restores
the recorded bytes after that comparison. Model settings, source, verdicts,
assertion values, warning text and message framing must still match.

Use this helper only in a separately recorded replay procedure. Keep the
original requests, responses, source pins and failed replay evidence. Record
the replay procedure's source hash and every substitution, and rerun public
verification and final grading. The helper does not authorize another model
call or alter the original experiment. It must not normalize feedback sent in
new inference requests or relax a grading outcome.

## Rejecting unaffordable policy experiments

`policyCostBound` in `scripts/fusion-policy-cost-bound.mjs` can reject a proposed
policy family using existing paired observations before another model call.
Supply complete rows (`id`, `mode`, `fullPassed`, `costMicros`, and
`normalizedMicros`) and groups with `taskIds` and `allowedModes`. Keep every
repetition of a source in one group. Fixed decisions have one allowed mode;
unresolved decisions may have several. The helper requires paired observations
for every allowed mode and excludes choices that lose a baseline success.

The default ceiling is 90% of strong-only cost on both cost bases. Each source
group contributes its cheapest eligible cost separately on each basis. These
optimistic minima may require incompatible choices. Missing observations are
errors, not zero-cost estimates. A rejected family cannot meet the requested
cost and preservation gates on these observations. A family that clears the
bound still needs prospective quality, cost, and latency validation;
`qualifies` is always false. This offline helper neither schedules inference nor
changes routing defaults or the spend ledger.


## Fixed-choice voting experiments

For a batch of aligned letter choices, the [three-model choice cascade](../benchmarks/fusion/fixtures/mmlu-pro-choice-cascade/README.md) plans which items need a third answer and applies the same exact vote to sparse results. Its large-model replay reports per-subject accuracy and call counts. For free-text replies, the opt-in `--review-mentioned-options` mode can also request a review of a shared answer when either worker mentioned multiple allowed labels. [Free-text input format and sparse review example](../benchmarks/fusion/fixtures/mmlu-pro-choice-cascade/README.md#review-agreeing-free-text-answers). Use the [next-worker CLI](../benchmarks/fusion/fixtures/mmlu-pro-choice-cascade/README.md#schedule-one-worker-at-a-time) to schedule serially from partial rows.

`scripts/fusion-exact-vote.mjs` exports `runExactVote(panel, invoke)`. It calls
workers sequentially and stops when the leading answer's weight exceeds every
competitor even if all remaining workers vote against it. A rounding margin
makes near ties continue. This certificate preserves the full panel's chosen
answer; it does not estimate correctness or repair correlated model errors.

With nonnegative safe-integer weights and a safe-integer total, the runner
also stops when every possible tie favors the current answer under the
declared worker priorities. In a two-worker, equal-weight panel, the
higher-priority worker's valid first answer settles the vote. An abstention
still leaves the second worker a chance to answer. See the [large-model
replay](../benchmarks/fusion/fixtures/helm-large-model-votes/README.md).

```js
import { runExactVote } from './scripts/fusion-exact-vote.mjs';

const panel = {
  version: 1,
  choices: ['A', 'B', 'C', 'D'],
  workers: [
    { id: 'worker-a', weight: 3, priority: 0 },
    { id: 'worker-b', weight: 1, priority: 1 },
    { id: 'worker-c', weight: 1, priority: 2 },
  ],
};
const result = await runExactVote(panel, async id => invokeAndParseChoice(id));
```

Freeze weights, canonical worker order, and unique nonnegative integer priorities before
evaluation. Lower priority numbers break final ties between supported answers.
The panel accepts 2–32 distinct choices and 1–64 distinct workers. Weights must
be finite and nonnegative, with a finite positive sum. The callback returns an
exact choice label or `null` for an abstention. Invalid answers and callback
errors stop the run. If all workers abstain, the answer is `null`.

An optional third argument, `{ selectNext }`, changes call order. The synchronous
selector receives a frozen snapshot with `observed` (`{ id, answer }` pairs in
call order) and `remaining` (worker IDs in canonical order). It returns one
remaining ID. Unknown or repeated IDs stop execution before another call.
Freeze the selector before evaluation and fit it on training data only; the
runner cannot enforce the data used by a caller's closure. Scores always sum
in canonical panel order so floating-point ties do not depend on scheduling.
The default remains sequential panel order. Programmatic
`replayFusionVote(input, { selectNext })` compares the scheduled run against
the canonical full panel; the replay CLI uses the default order.

The callback owns provider admission, deadlines, cancellation, usage settlement,
and response parsing. This experimental runner does not connect to the Worker
request path. Free-form prose is not an interchangeable choice label.

For an offline replay, add `cases` to the panel. Each case contains `answers`
and nonnegative finite `costs` arrays in worker order. Run:

```sh
node scripts/replay-fusion-vote.mjs replay.json
node --test test/fusion-exact-vote.test.mjs
```

The replay accepts a regular JSON file up to 4 MiB and at most 10,000 cases.
It checks every answer, compares early-stop answers with full-panel answers,
and reports aggregate calls and historical costs without making model calls.
Training and selection costs, present-day pricing, latency, and answer accuracy
require separate measurements. Use training data to select call order and an
independent evaluation to qualify any quality or cost claim.

### Run a panel against an endpoint

`scripts/run-fusion-vote.mjs` connects the fixed-choice runner to a Chat
Completions endpoint. Each worker adds a `model` field to the panel above, and
the input adds a `prompt` string. For example:

```json
{
  "version": 1,
  "prompt": "Which choice satisfies the supplied problem: A or B?",
  "choices": ["A", "B"],
  "workers": [
    { "id": "first", "model": "provider/model-a", "weight": 1, "priority": 0 },
    { "id": "second", "model": "provider/model-b", "weight": 1, "priority": 1 },
    { "id": "third", "model": "provider/model-c", "weight": 1, "priority": 2 }
  ]
}
```

A worker can supply an optional `instruction` string (up to 4,096 UTF-8
bytes). The client adds it ahead of the shared JSON response instruction for
that worker. For example, set the second and third workers to the same model,
set their three priorities to 1, 2 and 0 in call order, and add
`"instruction": "Compare the options and check the most plausible alternative."`
to the third worker. With three equal votes, two matching early choices settle
the decision before the third request. Each worker sees the same original
question. Trained scheduling policies bind the exact instruction by SHA-256.
Changing a worker's instruction requires a matching policy.

For a two-reader panel, set `referenceChoice` to the choice supplied by an independent source such as retrieval.
Give each worker weight 1. The first reader's agreement with the reference settles the request after one call.
On disagreement or abstention, the second reader votes. Two matching votes return that choice. Three different
choices or insufficient agreement return `answer: null`. The client sends only the prompt and model instruction
upstream. Keep the reference out of the prompt to preserve an independent reading.

```json
{
  "version": 1,
  "prompt": "A passage says that Meridian released a new album. Which entity is intended? A: Meridian Museum. B: Meridian (band).",
  "choices": ["A", "B"],
  "referenceChoice": "B",
  "workers": [
    {"id": "first", "model": "provider/first-reader", "weight": 1, "priority": 0},
    {"id": "second", "model": "provider/second-reader", "weight": 1, "priority": 1}
  ]
}
```

The reference contributes no model call or token usage. Select the cheaper reader first when the two call orders
have comparable agreement rates with retrieval. Replay and scheduling-policy training accept the same field.
A stored policy binds the reference choice along with the panel.

Set `CLAWROUTER_API_KEY` for the selected endpoint, then run:

```sh
node scripts/run-fusion-vote.mjs https://router.example/v1/chat/completions panel.json
```

The endpoint must support strict JSON-schema responses and the selected models.
Workers run sequentially; mathematically unnecessary calls are skipped. Each
request allows 256 output tokens. The default request timeout is 30 seconds,
within a two-minute panel deadline. Programmatic callers can use
`runFusionVote(input, { endpoint, apiKey, signal, deadlineMs, requestTimeoutMs, selectNext })`;
deadlines are capped at five minutes. HTTPS is required except on loopback.
Redirects are rejected. The optional synchronous `selectNext` uses the same
frozen snapshot contract as `runExactVote`. Preflight validates the panel
without invoking the selector. An invalid selection or selector exception
returns `vote_selection_failed` and preserves earlier call receipts. The CLI
uses the default panel order unless an explicit policy file is supplied.

The result contains the selected answer, called workers, and reported token
usage. Missing or malformed usage stays `null`, and `usageComplete` is false.
The client does not estimate monetary cost or replace the endpoint's admission,
quota, or billing checks. HTTP errors, incomplete responses, cancellation and
invalid answers stop the panel without retries. Failure results retain prior
call status and known usage; the CLI exits nonzero. Prompts, raw completions,
keys, and provider error bodies are omitted from results.

This is an explicit caller-side experiment. It neither activates a Worker
routing strategy nor establishes that the selected panel improves quality.


### Load a data-only scheduling policy

Pass an optional policy file to the CLI:

```sh
node scripts/run-fusion-vote.mjs https://router.example/v1/chat/completions panel.json policy.json
```

A version-1 policy contains `panel` and `entries`. Copy the panel's `version`,
`choices`, and `workers` into `panel`; omit the prompt. Worker IDs, weights,
priorities, order, and any model IDs must match. For example, one entry is:

```json
{ "answers": [-2, -2, -2], "next": "third" }
```

The `answers` array follows canonical worker order: `-2` means unobserved,
`-1` means abstained, and `0` through `choices.length - 1` identify observed
choices. `next` must name an unobserved worker. Duplicate states and malformed
entries fail before dispatch. Missing states fall back to the first remaining
worker in canonical order. Policy files allow at most 20,000 entries and 4 MiB.
No policy code is evaluated.

Programmatic callers can use `await createVotePolicy(input, policy)` from
`scripts/fusion-vote-policy.mjs` and pass the returned `selectNext` to
`runFusionVote` or `replayFusionVote`. The table cannot alter vote weights or
bypass the exact stopping certificate. It only changes call order. Freeze the
table using training data and evaluate separately before claiming savings;
loading a table does not qualify its training procedure or cost estimates.

### Train call order offline

Create a training file with the same `version`, `choices`, `workers`, and
`cases` fields used by the replay tool. Each case contains complete `answers`
and nonnegative `costs` arrays in canonical worker order. Model IDs are optional
for offline replay; include them when binding the policy to an endpoint panel.

```sh
node scripts/train-fusion-vote-policy.mjs training.json policy.json
```

The trainer uses observed answer patterns and recorded costs to minimize
expected remaining call cost. It never reads correctness labels or changes
vote weights. Every stopping decision uses the existing exact-vote certificate.
Equal-cost choices follow canonical worker order. The output contains a bound
policy and training-only cost statistics, and an existing output file is never
overwritten.

Training is limited to eight workers, 10,000 cases, 50,000 explored states,
20,000 policy entries, and 5,000,000 row visits. Input and output files are each
limited to 4 MiB. Exceeding a limit fails without writing a partial policy.
These limits bound offline search; there are no model calls.

Recorded costs are assumed independent of call order. Training statistics omit
training cost and do not prove savings on future requests. Freeze the trained
policy, then replay separate evaluation traces:

```sh
node scripts/replay-fusion-vote.mjs evaluation.json
node scripts/replay-fusion-vote.mjs evaluation.json policy.json
```

Compare the reported mean costs and calls. Both commands verify the full-panel
answer for every case. The optional policy file has the same 4 MiB limit and
panel binding as live execution. Live pricing, cache behavior,
model changes, and latency require their own evaluation.

## Compare two answers against an independent reference

For instruction-following evaluations, the optional evidence judge first asks for a checklist and a reference answer using only the instruction. Its third call compares both candidate answers against that evidence. It can run over a caller-provided chat transport or emit the message arrays for batch submission. The historical paired benchmark includes direct, reordered and conditional multi-model controls. [Evidence judge, CLI examples and replay](../benchmarks/fusion/fixtures/llmbar-evidence-judge/README.md)

The [ToolPRMBench action-choice replay](../benchmarks/fusion/fixtures/toolprm-action-panel/README.md) compares three published judges, a confidence cascade and a same-output control on 445 paired cases.

## Retrospective fallback replay

`node scripts/fusion-fallback-replay.mjs [study.json]` runs offline. Its default input is the pinned [replay fixture](../benchmarks/fusion/replay/livecodebench.json). The [original study](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/fusion-livecodebench-study.md) documents its limitations. This is not a current model recommendation.
