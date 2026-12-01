# Live Fusion pilot

The [small-model effort and latency study](fusion-medium-latency-study.md)
records a five-source development comparison with medium-first Fusion:
strong-model quality was preserved at lower cost, but workflow latency failed
the promotion gate. It does not change production routing.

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

### Declared-scope routing experiment

Set `FUSION_PAIR_POLICY=scope` on the native paired repair runner to replace
the architect arm with a deterministic selection: one editable source file uses
the cheap model, while multiple editable files use the strong model. All arms
receive initial editable source and the same call, time, and spending limits.
The report records the selected model and charges only calls actually made.

This is a benchmark hypothesis, not a production classifier. It requires the
caller to provide a trustworthy repair scope before inference; it cannot infer
that scope from an arbitrary prompt. Freeze the rule before evaluating unseen
tasks, and compare complete paired cohorts. Passing visible tests or receiving
a model's approval does not establish correctness; isolated acceptance decides
the score. The scope policy does not use acceptance outcomes to select models.

`benchmarks/fusion/scope-workloads.json` declares a separate prospective cohort.
Its `development` schema label does not prove it is unseen: report exposure
history and source revisions with each run. Qualify all four baseline/oracle
checks before inference. This option does not change production routing.

### Small-model evidence, 2026-11-07

These are single-trial repository repairs with isolated acceptance tests. The
controls receive the same initial editable source, and execution order rotates.
Do not combine cohorts or interpret a passing visible test as a correct repair.

| Cohort and limits | Cheap only | Strong only | Review cascade |
| --- | --- | --- | --- |
| Four development repairs; 12 calls, 300 seconds | 3/4; $0.054320 | 3/4; $0.543629 | Not matched at these limits |
| Two prospectively frozen repairs; 24 calls, 600 seconds | 1/2; $0.019827 | 2/2; $0.518835 | 1/2; $0.065743 |

Cheap is GPT-6 Luna with no reasoning; strong is GPT-6.1 Sol with medium
reasoning. Both use an 8192 output-token ceiling. Costs are published-tariff
estimates applied to reported usage, not invoice totals. The development tasks
are `gmi-unified-selectors`, `bedrock-error-message`, `responses-literal-path`,
and `unpriced-native-speech`. The prospective tasks are
`sigv4-encoded-query` and `opaque-responses-input`.

The development result is a 90.0% cost reduction at the same observed score.
The holdout shows why that is not evidence of general quality parity: the
strong control solved an accounting repair that the cheap control missed.
A strong textual reviewer also accepted a cheap accounting candidate with two
failing acceptance tests. Those independent test results were recorded only
for diagnosis and were never shown to the policy. Textual approval is not a
validated substitute for execution.

The review policy was frozen at source `c8cb06187aabe7d261cd4deba74acd2b87d5cdce`
before holdout exposure. It permits up to 12 cheap-author calls, one strong
review, and strong revision after rejection, all within the 24-call total.
The equal-source development controls used source
`eb03ad5` and the same agent implementation; source preloading is the explicit
configuration difference from earlier controls without it.

The declared-scope experiment uses `scope-workloads.json`. All three fixtures
pass original-visible and oracle-visible checks; broken acceptance fails in
3, 4 and 10 tests respectively, and each oracle passes its full acceptance
suite. The completed HTTP/1.1 campaign at source `df967b4` gave every arm
24 calls and 600 seconds. Cheap-only solved 1/3 for $0.095080, strong-only 1/3
for $0.999845, and scope routing 1/3 for $0.433089. Every arm solved Runway and
missed both remaining repairs. Scope added no quality over cheap-only or the
matched-cost random-mixture expectation. Earlier HTTP 503 and transport-failed
attempts remain incomplete; their unknown-call reservations stay in the
campaign spending ledger and are excluded from these per-arm comparisons.

Current recommendation: inexpensive models are useful smoke-test workers, but
keep correctness checks external and measure the quality loss on held-out
repairs. No measured multi-model quality improvement has been established by
these experiments, and no production default changes follow from them.

### Independent check-policy holdout

`benchmarks/fusion/check-holdout-workloads.json` pins three further repairs:
StepFun inclusive cache accounting, Cohere observed versus billed usage, and
scalar fal music MIME validation. Qualify unchanged visible tests, oracle-visible
tests, original acceptance failure and repaired acceptance success before any
model call. Freeze the policy before exposing these instructions to a model.
The schema label `development` is not evidence of exposure history; record
that history with results. Selection and qualification alone do not establish
a performance improvement.

### Executable-check experiment

`FUSION_PAIR_POLICY=contract` replaces the third paired arm with a strong test
author and cheap repair worker. The test author has up to two calls to produce
a probe that fails with an assertion on the original source. The cheap worker
gets at most ten calls and sees the frozen probe. A fresh sandbox checks its
candidate; a failed check or visible suite triggers strong repair from the
original source with the remaining call and time allowance. Invalid probes
also fall back to strong repair. Known-cost truncated or empty test-author
responses consume one of the same two attempts; uncertain charges and refusals
still stop the campaign. Every model call uses the shared trial ledger.

Generated checks can be incomplete or wrong. The fallback's probe result is
reported but does not replace independent acceptance. Reports retain only the
probe digest and finite outcomes, not its source. This experimental option
does not change production routing or claim a quality improvement.

The initial three-task executable-check development run at `694d0f4` solved
1/3 in every arm: cheap-only $0.131493, strong-only $0.897908, generated-check
policy $0.463669. Runway passed after escalation. The pricing candidate passed
its generated check but failed four independent acceptance tests. Native
routing failed when test generation exceeded its output limit. This is no
quality gain and no reason to activate the policy. Subsequent fallback changes
are a new policy revision and need their own evaluation.


### Context and independent contract results

At source `fc759001d012cd9f5e0aa3274ddb83424d275d1e`, an exposed pricing
repair received the same original compiler declarations and accounting consumer
excerpt in every arm. Cheap-only failed; strong-only and contract each passed
all 76 acceptance tests. Contract cost $0.081922 versus $0.266505 for strong,
a 69.26% observed saving. It took 50.9 seconds versus 30.9 seconds. This is one
development task, not evidence of general superiority or model-diversity benefit.

The same policy was then frozen before first model exposure to the three tasks
in `check-holdout-workloads.json`. Every arm had 24 calls, 600 seconds and an
8192 output-token ceiling per trial. Costs include all policy calls and failures.

| Arm | Correct repairs | Cost | Calls | Sum of trial time |
| --- | --- | --- | --- | --- |
| Cheap only | 1/3 | $0.071127 | 31 | 168.6 s |
| Strong only | 2/3 | $1.211077 | 43 | 198.7 s |
| Contract | 2/3 | $1.183577 | 52 | 394.9 s |

Strong and contract both solved StepFun cache accounting and scalar fal MIME;
all arms missed Cohere billed units. Cheap's StepFun trial ended with a
known-cost truncated response and remains a failed trial. Contract's Cohere
candidate passed its generated probe but failed independent acceptance.
The 2.27% aggregate cost saving comes with nearly twice the elapsed time and
no quality gain over strong-only. Three single-trial repairs do not establish
a reliable cost advantage. Same-workflow single-model controls are needed
before attributing any observed benefit to mixing models. These results do not
justify changing production defaults.

### Second independent contract cohort

The same policy at source `3e4f0ad2d2dfa89fa766a207b9b38b131248586e`
was tested on three newly exposed qualified repairs: Titan Multimodal errors,
declared native identity and scalar-only native music response context. The
call, output and time limits matched the first independent cohort.

| Arm | Correct repairs | Cost |
| --- | --- | --- |
| Cheap only | 1/3 | $0.029479 |
| Strong only | 2/3 | $0.403979 |
| Contract | 1/3 | $0.494573 |

All arms passed Titan and missed music. Strong alone passed native identity;
contract accepted an incorrect cheap patch after its generated check passed.
The music fallback also passed its generated check but failed acceptance.

Across both independent cohorts, cheap solved 2/6 for $0.100606, strong 4/6
for $1.615056, and contract 3/6 for $1.678150. Summed trial time was 312.2,
300.0 and 696.1 seconds respectively. The original contract policy fails the
predeclared screen: no strong-model regression, at least 20% cost saving,
and no more than twice strong-model elapsed time. This rules out promoting
that policy based on these experiments. Generated checks remain fallible.

### Private contract checks

Set `FUSION_PAIR_POLICY=contract-private` to keep the generated regression
probe out of the cheap worker's context. The author still writes and qualifies
the probe against original source, then the cheap worker repairs independently.
The coordinator checks the returned patch in a fresh sandbox. On failure, the
strong fallback receives the probe and diagnostic feedback. Call and spending
limits, fixed controls, and final independent acceptance remain unchanged.

This tests whether exposing an incomplete generated check steers the worker
toward that check rather than the full requirement. It does not make generated
checks complete or trustworthy. The report names the policy and records
`contractExposed: false`; no quality or cost improvement is presumed.

The first development ablation with private checks solved 2/3 repairs for
$0.697378 and took 357.2 seconds. It recovered the native-identity failure but
still missed music. The earlier direct strong control solved 2/3 for $0.403979
in 101.3 seconds. These non-contemporaneous observations show no economic
advantage and do not justify promotion.

### Same-workflow contract controls

Set `FUSION_PAIR_POLICY=contract-cheap` or `contract-strong` to run the same
contract workflow with one model handling every role. These controls preserve
test generation, qualification, cheap-stage turn allocation and fallback; only
the model assignment changes. The report names the selected policy and records
the actual model and cost for every call. Fixed cheap-only and strong-only arms
still run alongside each policy.

Compare these controls with `contract` on the same qualified tasks, source and
limits before attributing a benefit to mixed models. Different call counts can
result from different model decisions. A lower price on one exposed task does
not establish general superiority or production readiness.


For a standalone ablation, set `FUSION_PAIR_CONTROLS=0` (or pass
`includeControls: false` to the runner). This runs only the selected contract
policy and labels the report `native-policy-repository`; it is not a complete
paired comparison and the paired analyzer rejects it. Use this to avoid paying
for repeated fixed controls, and disclose any comparison to earlier controls as
non-contemporaneous. The default still runs all three arms. Budget admission
retains the conservative three-arm reservation bound.

### Workflow validation cohort

`benchmarks/fusion/workflow-holdout-workloads.json` pins three further repairs:
Titan Multimodal error messages, declared native model identities and scalar-only
native music response context. Qualify the original visible suite, repaired visible
suite, original acceptance failure and repaired acceptance success before use.
A proposed grant-report fixture was excluded before model exposure because its
original code already passed the selected acceptance suite.
Freeze the selected workflow and record first model exposure separately from
the schema label. This manifest alone makes no performance claim.

### Supplied-reproducer workflow

`contract-provided` evaluates a distinct coding workflow where the request
already contains a regression reproducer. The fixture records the bounded
probe in `reproducer`. Qualification requires it to fail with an assertion on
the original source and pass on the historical repair, alongside all existing
visible and independent acceptance checks. Every baseline receives the same
probe. The cascade executes it against each candidate and escalates after a
failed check; it makes no model call to author a test.

The GMI selectors, literal Responses path and Voyage usage fixtures pin this
input contract. Their supplied reproducers cover an observable reported bug;
the separate acceptance suites cover additional behavior. Do not compare this
workflow with tests-hidden baselines or call its reproducers independent final
acceptance. Generated-check results remain separate and unchanged.

First three-task paired trial: cheap solved 2/3 for $0.041099, strong 3/3
for $0.524965, and supplied-reproducer cascade 3/3 for $0.581189. Summed
elapsed times were 143.635s, 101.497s and 176.300s respectively. The cascade
retained quality but cost 10.71% more than strong, failing the predeclared
20% saving screen. This is a small pilot, not deployment evidence.

The shared repair agent states exact-file navigation, the empty-path search
default, literal query bounds and the 1–8 edit limit. Invalid navigation and
edit requests receive the same actionable feedback in every model arm. This
changes the common scaffold, so results from earlier instructions are historical
comparisons, not contemporaneous controls for the revised agent.

The shared-guidance development rerun solved 1/3 with cheap ($0.087462),
3/3 with strong ($0.553221), and 3/3 with the cascade ($0.654312). The
cascade cost 18.27% more than strong; clearer tools did not produce an
economic gain. Summed elapsed was 140.495s, 102.845s and 174.969s, with
Docker qualification overlapping part of this run. These timings are
descriptive and are not isolated performance measurements.

The cheap stage must explicitly submit a completed repair before it can end the
contract cascade. A partial patch from a turn-limited, budget-limited or unfinished
executor cannot bypass strong fallback merely by passing the supplied check and
visible tests. Fallback still uses the remaining shared time, call and spend limits.
This does not establish that a submitted patch satisfies every requirement.

`contract-handoff` keeps the supplied-reproducer workflow and call limits but
installs a failed or unfinished cheap candidate in the strong executor's fresh
sandbox. Only declared editable source transfers; predecessor tests, working
notes and conversation history do not. The strong worker treats that source and
failure feedback as untrusted, and the supplied probe and hidden acceptance
still run independently. Both interactive and matched single-draft executors
support the policy. `contract-provided` and `contract-refine` retain their
original-source strong fallback; edit/completion handoff remain strong-to-cheap
policies. This opt-in source-transfer experiment makes no quality or cost claim
and does not change production defaults.

`FUSION_CHEAP_MAX_CALLS` sets the contract workflow's cheap-stage allowance
(integer 1–59, default 10). The runner records it as `cheapMaxCalls`. The stage
uses at most the remaining shared call budget minus one, preserving a fallback
call. Test generation, when enabled, consumes that same shared budget. This
setting changes allocation, not the trial spend ceiling or the fixed controls'
call allowance. A larger value can help a cheap worker finish, but can also
leave too little time or too few calls for the strong fallback. Freeze both
this value and total `maxCalls` before comparing runs.

The first exposed-task allocation run (20 cheap calls within 40 total) solved
2/3 for $0.287720; the matched strong control solved 3/3 for $0.476787.
The cascade saved 39.65% but accepted an incomplete GMI repair and therefore
failed the no-regression screen. The default allowance remains 10. These are
three development tasks, not independent holdout evidence.

### Single-draft supplied checks

For baseline calibration without a supplied reproducer, combine
`FUSION_PAIR_EXECUTOR=single-draft` with `FUSION_PAIR_CONTROLS_ONLY=1`.
Each fixed model gets one patch attempt and independent acceptance grading.
No candidate or fallback runs, so these receipts do not establish a Fusion gain.

`FUSION_PAIR_POLICY=contract-draft` uses one cheap-model call to propose
1–8 exact source edits. It receives the original editable source, declared
read-only context, visible test examples and the supplied reproducer. The
runner applies valid edits in an isolated sandbox and runs visible tests;
the existing contract gate checks the candidate in a separate fresh sandbox.
A failed or malformed draft falls back to the original-source strong worker,
with the remaining shared call and time budget. Unknown charges and refusals
stop execution. A settled empty or truncated draft consumes its call and falls
back without applying partial output.

An incomplete visible-test run stops one-shot and refined drafts with
`incomplete_test_run`. It does not trigger another draft, a probe, or strong
fallback. Complete assertion failures remain eligible for correction or fallback.

Both fixed controls receive the same supplied reproducer and shared ceiling.
The cheap-stage allowance does not add draft calls: this policy always makes
one draft attempt. This is an opt-in benchmark policy with no demonstrated
quality or cost gain yet; production defaults are unchanged.

Single-draft development results (three previously exposed repairs):

| Cheap reasoning | Cheap solved / cost | Strong solved / cost | Cascade solved / cost |
| --- | --- | --- | --- |
| none | 2/3 / $0.086882 | 3/3 / $0.484602 | 3/3 / $0.472985 |
| medium | 3/3 / $0.054392 | 3/3 / $0.489671 | 3/3 / $0.504312 |

The no-reasoning cascade saved only 2.40%, below the 20% development threshold.
The medium-reasoning cascade cost 2.99% more than strong and was dominated by
cheap-only. Neither configuration advances to the untouched operational cohort.
These results calibrate the benchmark scaffold; they do not establish general
model superiority or justify changing production defaults.

### Bounded draft repair

`FUSION_PAIR_POLICY=contract-refine` allows up to three cheap patch attempts,
limited further by the shared cheap-stage allowance. After a failed attempt,
the next request receives the current editable source and bounded executable
check feedback. Each check runs in a fresh sandbox. The outer contract gate
still independently checks the final candidate before accepting it or using
the original-source strong fallback. The fixed controls, hidden acceptance,
and total call, time and cost limits are unchanged. This is an opt-in
experiment; it does not change the single-draft or production defaults.

The first bounded-repair development run solved 2/3 for $0.258246, versus
3/3 for cheap-only ($0.065905) and 3/3 for strong ($0.383451). The Voyage
repair passed its supplied probe but failed hidden acceptance. This rejects
promotion even though aggregate cascade cost was lower than strong.

### Matched one-shot execution

`FUSION_PAIR_EXECUTOR=single-draft` applies the same one-patch executor to
both fixed controls and the strong fallback, rather than comparing a cheap
draft against an interactive strong agent. It requires a supplied-check policy
and is recorded as `executor` in the report. The default remains `interactive`.
A fixed control makes one draft; the cascade can use a cheap draft followed by
one original-source strong draft when verification fails. All attempts count.

`contract-provided-strong` and `contract-provided-cheap` keep that same supplied
check and fallback scaffold but map both roles to one model. Use these ablations
to distinguish a model-combination gain from the value of a second attempt.
Policy-only ablations remain explicitly separate from paired-control reports.

For a comparison of the fixed models alone, set `FUSION_PAIR_CONTROLS_ONLY=1`
or pass `controlsOnly: true`. Both models retain the same executor, task context,
supplied reproducer and per-trial limits. No candidate or contract workflow runs.
Keep `includeControls` enabled. The selected policy still determines whether
the supplied reproducer is required and visible to both controls.

These reports use `kind: native-controls-repository`, list only `cheap` and
`strong`, and cannot be passed off as three-arm fusion evidence. The three-arm
analyzer rejects them. Budget preflight counts the actual selected arms in all
modes; execution still meters every call and reserves unknown charges.

The interactive agent may retry one truncated response when a call and time
remain. It discards the partial action and requests a shorter complete action;
the original call remains charged. Reports count `truncationRetries` and include
a rejected `truncated_output` event. A second truncation ends the trial. The
agent does not retry unknown charges, refusals, or other provider errors. No
spending, output-token, time, or total-call limit is increased.
Paired-run call ledgers retain normalized finish reasons and response outcomes
without storing partial response text.


Matched one-shot results on the same three exposed development repairs:

| Strategy | Solved | Total API cost | Summed elapsed |
| --- | --- | --- | --- |
| One cheap draft | 1/3 | $0.003417 | 61.234s |
| One strong draft | 1/3 | $0.073903 | 41.791s |
| Cheap draft, then strong on failed check | 2/3 | $0.072998 | 118.156s |
| Strong draft, then strong on failed check | 2/3 | $0.071008 | 97.148s |
| Cheap draft, then cheap on failed check | 1/3 | $0.009432 | 136.664s |

The single-model retry controls ran after the paired comparison; they were not
interleaved arms. All used the same one-shot executor, supplied check, medium
cheap reasoning and four-call shared ceiling. The strong retry matched the
mixed route's quality at lower cost and latency. These observations do not
establish a benefit from mixing models. No candidate advances from this study.
Costs use reported usage and published tariffs, not provider invoices.

A subsequent interactive-agent calibration used medium cheap reasoning and
20 cheap calls within 40 shared calls. All three arms repaired its first GMI
case. The next strong-control API call failed at the transport boundary without
a response or usage, so the run stopped with its full reservation retained.
There are no complete three-case totals or promotion result for this run. Its
partial outcomes must not be combined with successful trials from other runs.

The repository repair agent and its executable checks run in the benchmark's
isolated local environment. The deployed Worker Fusion route supports single
model execution and adviser/synthesizer requests; it does not execute client
repository tools or the benchmark's regression checks. A successful repair
benchmark would still require a caller-side agent integration and separate
end-to-end validation before describing it as deployed verified repair.

A complete interactive calibration repeated the same three exposed cases with
medium cheap reasoning and 20 cheap calls within 40 total. Cheap solved 3/3
for $0.061654, strong 2/3 for $0.371022, and the cascade 3/3 for $0.339482.
The strong Voyage attempt exhausted its 8192-token output cap; its known cost
is retained and the attempt counts as an error. Summed elapsed times were
201.027s, 123.990s and 259.363s respectively. The cascade saved only 8.50%
and took 2.09 times the strong control's elapsed time. It failed both the
20% saving and two-times latency gates. Cheap-only was 83.38% cheaper than
strong on these exposed cases; independent validation is still needed.

The first prospective fixed-model block did not complete. Cheap repaired the
credential-alias case and passed all 68 acceptance tests. The strong control's
first request then returned HTTP 400 with a token-limit classification and no
usage. The run stopped, retaining its full reservation. This partial result is
not a comparison or evidence of general superiority; the second block was not
started. Separate synthetic requests with the same output limit and a similar
request size succeeded, so the original rejection remains unexplained.


### Operational holdout candidates

`benchmarks/fusion/operational-holdout-workloads.json` defines three historical
repair candidates: canonical credential aliases, bounded catalog health reads,
and invalidated cache publication. Each includes a supplied reproducer and
separate historical acceptance tests. Qualify each original and repaired image
before model inference. The manifest uses the current `development` schema
label; first model exposure and prospective status belong in the run record.
This dataset definition alone makes no quality, cost or qualification claim.

Qualification passed for all three candidates: original and repaired visible
suites pass; original acceptance fails 1, 4 and 3 checks respectively, while
repaired acceptance passes 68, 33 and 60 tests. Each supplied reproducer fails
on original source and passes on the historical repair. The credential case
uses contract acceptance because the original full runtime suite hangs; the
cache case uses integration checks instead of private bookkeeping assertions.
No model inference on these candidates is included in this fixture change.

These candidates were unexposed at registration. Consult the benchmark run
records before reuse; after model exposure, they are development cases rather
than fresh holdouts.

### Shared truncation-recovery pilot

Two complete blocks at source `0d4b2a0745886146da3522d23e77238b3b46b961`
compared the same catalog-health and cache-publication repairs. Each arm used
the interactive executor, supplied reproducer, medium cheap reasoning, 8192
output tokens, 600 seconds and a $2 trial ceiling. The cheap stage had 20 of
40 shared calls; fixed controls had 40 calls. Settings did not change between
blocks. Four attempts per arm represent two distinct repairs.

| Strategy | Solved | Usage-tariff cost | Summed elapsed |
| --- | --- | --- | --- |
| Cheap | 1/4 | $0.228726 | 1182.158s |
| Strong | 2/4 | $1.542267 | 420.322s |
| Supplied-check cascade | 1/4 | $0.131489 | 796.786s |

The cascade lost one strong-control success and falsely accepted three repairs.
All four candidate attempts used only the cheap model; its one win over the
cheap control was another cheap sample, not a model-mixing benefit. The pilot
failed its quality and no-regression criteria despite lower cost. No truncation
retry occurred, so this run does not measure the recovery change's benefit.
Both reports were complete and all new calls settled. Costs apply published
tariffs to usage; they are not provider invoices. Do not promote this policy.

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


## Fresh native repair smoke (December 2026)

A [three-task native smoke](fusion-fresh-native-study.json) compared cheap-only,
strong-only, and cheap-first Fusion on Markdown numeric precision, Retry-After
bounds, and atomic schema rollback. These are three repairs in two public
repositories, with one fresh generation per strategy. Their source was excluded
from recorded campaign inputs before inference; pretraining exposure is unknown.
Source references: [numeric precision](https://github.com/openclaw/notcrawl/commit/89eaeef880ff2dd2cff29ea50f25418a69aa52f2),
[retry bounds](https://github.com/openclaw/slacrawl/commit/41a28ebcc58bcfabfb675cc138b0f81ca2b204c4), and
[schema rollback](https://github.com/openclaw/slacrawl/commit/5b1fc3c06c01251191bfa0fc3ea8204219a13bea).

The original package tests and fixtures were retained. Each original baseline
passed; independent public and hidden regression partitions failed on the parent
and passed on the reference. Six reference preflights also passed in the final
runner. All strategy selections completed before full grading. Strong-only and
Fusion had the same allowance for one strong repair after a public failure.

| Strategy | Solved | Usage-tariff cost | Normalized cost | Workflow time |
| --- | --- | --- | --- | --- |
| Cheap-only | 3/3 | $0.003951 | $0.012624 | 27.220s |
| Strong-only | 3/3 | $0.152056 | $0.122662 | 37.357s |
| Fusion | 3/3 | $0.013587 | $0.012555 | 25.197s |

Fusion used 91.1% less tariff cost, 89.8% less normalized cost, and 32.5% less
workflow time than strong-only in this run. However, no repair was invoked: all
nine public checks passed initially. Fusion therefore behaved as another
cheap-only sample. Cheap-only solved every task and cost less. The run supports
cheap-first routing on these cases; it does not demonstrate a collaboration gain
or qualify production routing. The development-lead gate remained false.

Tariff costs use recorded token usage and fixed native prices, not invoices.
Normalization prices all input tokens at the ordinary input rate; differing
cache usage explains part of the tariff-cost spread. Workflow time includes
model calls and public verification, excluding shared reference warmup and final
grading. Three cases and one draw per strategy cannot establish a stable latency
or quality difference. The complete run cost $0.169594 in inference.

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
