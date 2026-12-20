# Fusion on repository work

The BBH pilot is a transport/composition smoke test. It does not justify a
product-quality claim. This development corpus measures whether an agent can
repair real repository regressions while preserving existing behavior.

## Task contract

`benchmarks/fusion/workloads.json` pins each broken parent and its known repaired
child. The agent receives the problem statement, parent source and existing
tests. It does not receive the fix revision, fixed source, or new regression
tests. These recent public tasks are development data, not a private holdout.

The first corpus covers catalog protocol validation, native model identity,
streaming response ownership, and Copilot catalog/request identity. Only the
declared source files are writable. Source dependencies remain readable.

### External task descriptions

For new external repair cohorts, freeze the author's problem description and
required behavior before inference. A commit title alone can omit requirements
checked by withheld tests. Passing those tests then measures whether the model
guessed the missing contract, not just whether it implemented the stated task.

`externalTaskBrief` in `scripts/fusion-task-brief.mjs` builds an opt-in instruction
from a public issue or PR title and body. Use `{mode: 'full'}` when evaluating the
complete public task. This preserves every body byte, including expected-output
examples in code fences, test sections and comments. Its provenance uses
`external-task-full-v1` and records `mode: 'full'`. An oversized input fails
instead of being shortened; `maxBytes` can be raised up to 32768.

The default `narrative` mode retains the existing `external-task-brief-v1`
behavior: it omits fenced code, template comments, and test, verification,
benchmark and status sections introduced by Markdown `#` headings. Use that mode
only for an explicitly narrowed task, since an omitted example can contain a
required output string or other acceptance condition.

Both modes record the source URL, exact title/body hashes and instruction hash.
Neither makes network or model calls. Full mode requires a nonempty body;
narrative mode requires prose after filtering. Neither falls back to the title.

Store the returned `instruction` on the task and `provenance` in the frozen
protocol. Keep the captured source body with the private experiment evidence so
the hashes and selected sections can be checked later.

Review the selected narrative against the task contract before freezing a cohort.
Section filtering cannot prove semantic completeness or remove every reference
to a solution or test. A PR's change narrative can contain implementation hints;
label that input as author guidance, not an independent pre-solution issue.
Keep code, executable acceptance tests and reference patches out of the input.

If a task description changes after evaluation, use a new protocol and keep the
old scores unchanged. Previously evaluated cases remain exposed development
data, even when their instructions are corrected.

Tasks that add modules may list up to 12 `newPaths`, each also present in
`editPaths`. The pinned parent must not contain them. Each disposable trial
creates empty files under existing, non-symlink source directories; the source
image remains unchanged. An agent may use an empty search string only for the
first write to an empty declared new file. Qualification, candidate replay and
final verification use the same initialization.

When regression tests need updated helper modules, declare up to 12
`oracleSupportPaths` under `worker/test/` or `test/`. These must be `.mjs` helpers,
not `.test.mjs` files. Full acceptance copies them from the pinned oracle into
each isolated baseline or repaired verifier. They are not agent-editable,
provided source context, or part of visible qualification. Initial source
images remain at the pinned parent. This separates test setup changes from
the source changes the model must produce.

## Qualification

Use a Node 24.22.1 slim image pinned by its pulled manifest digest:

```sh
node scripts/qualify-fusion-workloads.mjs node@sha256:<digest> /tmp/qualification.json
```

The command builds frozen dependency images from Git blobs, without installing
into the checkout. Each task must satisfy all three checks:

1. The parent's visible tests pass.
2. The parent fails the fixed revision's regression tests.
3. Replacing only the permitted source files with the known repair passes both.

All three use the same container image and test commands. A test process that
does not produce a complete, nonempty TAP summary does not qualify. A failed
qualification must be repaired or excluded before model inference.

Research callers can opt into `countTestTimeoutsAsFailures` in `check()` or
`testResult()`. Node reports a test's declared timeout as a cancellation. This
option counts it as a failure only when a complete flat TAP census accounts for
every test and every cancellation has `testTimeoutFailure` diagnostics. The
process must exit with code 1. Unresolved, parent, nested, and runner cancellation
remain invalid. A timed-out candidate never passes. Freeze this option in a new
experiment protocol; it does not reinterpret existing receipts.

Containers run as an unprivileged user with CPU, memory and process limits, a
read-only root, no network, no credentials and no host bind mounts. Each trial
gets a fresh writable work directory. Final verification runs in another fresh
container; only permitted source files cross that boundary. The known repair
and hidden tests never enter the agent's container. Builds can access package
registries to install the repository's frozen trusted dependencies.

The receipt stores revision/task/image identities, pass/fail counts and output
hashes, not test logs or model content. Task-owned image tags remain available
for the subsequent agent run. Do not remove images or containers from unrelated
sessions. Container isolation and hidden tests do not make arbitrary generated
code tamper-proof; inspect suspicious solutions and verifier behavior before
any quality claim.

## Experimental controls

Compare cheap and strong single agents with the same tools, source, test
feedback, dollar ceiling and wall-clock deadline. A strong baseline can revise
its patch using the remaining budget. Compare the existing Panel separately
from a test-gated cheap-to-strong cascade. Later, test cheap planning support
with a strong implementer; do not assume cheap implementation is equivalent.

Charge every model turn, rejected draft and checker. Preserve unknown charges
as reservations. Report completed tasks within budget, regression preservation,
latency, spend, escalation and harmful advice. Do not pool development and
holdout results or count failed/incomplete trials as missing data.

Freeze strategies on development data before a broader private evaluation.
An efficacy claim needs repeated unseen tasks, a predeclared comparison and
uncertainty clustered by task. Product rollout remains gated on those results.

## Agent comparison

The credential-free `Benchmark Fusion` package-only workflow also produces
`fusion-agent-benchmark.mjs`. Run that artifact from this repository checkout
with the qualified local task images and `GITHUB_SHA` set to the packaging SHA.
Inject existing `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` only into the host process;
they never enter the execution containers. Use the selected network proxy for
Node explicitly when required by the local connection.

```sh
node /path/to/fusion-agent-benchmark.mjs /path/to/qualification.json /path/to/fresh-results
node scripts/evaluate-fusion.mjs /path/to/fresh-results/runs.json --baseline strong --development
```

The initial calibration is four tasks, four strategies and one trial per pair:
Luna, Sol, the existing Luna/Sol/Claude Panel, and a test-gated cascade. Every
agent can inspect source, apply exact search/replace edits, and run the same
visible tests. Sol is a multi-turn baseline with repair opportunities, not a
one-shot answer. All agents get ten turns, a three-minute agent deadline and a
$0.20 inference ceiling. Panel spends its extra calls within that same ceiling.
The campaign also carries the previous $0.190914 usage/uncertainty ledger and
has a $5 combined ceiling. Known settled savings may be used; unknown costs
remain reserved and block more inference. An interrupted trial is recorded with
error status and zero score; the campaign remains incomplete. Do not treat a
reservation as a confirmed charge or silently start a replacement campaign.

Cascade gives Luna two turns. Passing the visible tests accepts that result;
otherwise Sol continues in the same workspace. Hidden tests then measure false
acceptance. This rule is deliberately inspectable, not a learned router or a
claim that visible tests fully prove correctness.

Records remain labeled `development`, and the evaluator requires an explicit
`--development` flag. Results include final hidden-test success, all model
charges, full trial wall time, tool time, escalation, invalid actions, failed
advisers, public-test false acceptance and source hashes. Bounded action/error labels and model finish reasons explain failed trials.
Source and model responses are not saved. Exact private-test counts must match the known repair.
No trained router, product strategy or deployment is enabled by this harness.


### Behavior probes and larger explicit experiments

Visible tests pass on the broken parent. Agents can submit a bounded Node ES
module through `probe` to reproduce a reported invariant and check their repair.
It executes through stdin for at most 15 seconds in the same isolated container.
Only allowed source files cross into the fresh hidden verifier; probe scripts and
outputs are not retained in run artifacts.

The original defaults remain unchanged. Explicit development configurations can
use larger reasoning/output allowances, up to the owner's $100 cumulative cap.
Every requested output token is reserved before dispatch; past unknown charges
remain included at their full reservation. A new run requires a budget that
includes all previous measured and reserved spend.

Source reads now return complete bounded files by default, with optional 400-line
ranges. Agents maintain private working notes across context eviction. Retained
source history has a byte ceiling, preventing repeated reads from consuming an
unbounded reservation. Neither working notes nor source history are saved.

### Complementary roles

`claude` is an independent single-agent baseline using the same tools and limits.
`planned` sends the initial source to Luna once, then gives its compact plan to
a Claude executor. `critique` uses Sol as executor and requests one Claude
review before accepting the first submission. Adviser text remains untrusted,
is not retained in artifacts, and every adviser call uses the same trial ledger.
These are development arms, not automatically enabled production strategies.

`handoff` gives Sol the first repair phase, then lets Claude inspect and edit the
current files independently. Handoff occurs on Sol's submission or after two
thirds of the shared turn allowance. The second phase receives the source and
untrusted predecessor notes. It uses the remaining original time, turns and
dollars; it does not reset the budget or trust visible tests as final grading.

### Transfer validation corpus

`benchmarks/fusion/validation-workloads.json` freezes four additional historical
repairs: GMI internal selectors, Titan Multimodal error handling, literal
Responses upstream paths, and unqualified native speech pricing. These are
public development-validation tasks, not a private holdout. They were selected
before the complementary-strategy results, and are not used to tune that run.

Pass the manifest as the third qualifier/standalone-runner argument, or as
`taskManifest` to `runExperiment`. Qualification still requires the broken parent
to fail and the known repair to pass. CI qualifies every bundled workload set. Missing pinned commits and their parents
are fetched explicitly, so aging beyond the shallow checkout does not break qualification.

### Independent candidate ensemble

`candidate-ensemble` runs Sol and Claude in separate source workspaces, then
starts a fresh Claude agent with both candidate source snapshots. The final
agent can install candidate `1` or `2`, run tests and behavior probes, and refine
the selected code. It does not receive either worker's reasoning or hidden-test
results. Workers run sequentially and each gets one third of the total turn
allowance; synthesis gets the unused turns. All phases share one trial ID,
inference budget and wall-clock deadline. Unknown charges stop the run.

Candidate source stays in memory. Artifacts record only phase labels, action
outcomes, source hashes, counts, costs and timings. A deterministic known-repair
fixture verifies selection and isolated final grading; it is not evidence that
models reliably choose the better repair. Compare live results against both
independent baselines before enabling this approach in the product.

For a workload with a supplied `reproducer`, the synthesis agent can use
`compare` with query `@reproducer`. It runs the exact task script on both
original proposals in isolated snapshots. The action receipt identifies the
probe source and records a pass, detected assertion failure or inconclusive
execution for each proposal. A timeout preserves completed verdicts and marks
any unfinished candidate unavailable. An inconclusive execution leaves the comparison
requirement outstanding unless an earlier comparison satisfied it. The agent can
also submit a custom comparison script.

When a workload supplies preservation probes, the synthesizer can also use
`compare` with `@preservation:1` for the first probe, `@preservation:2`
for the second, and so on in task order. Each comparison records a verdict
for each original candidate. The reported issue still requires its own
comparison, and the final delivery still replays the pinned preservation probes.

On the OpenRouter music fixture, a local Qwen3-Coder-Next Q4 smoke test compared
the historical reference and a missing-header control in both orders. Inline
comparisons used 1,840 output tokens across the two two-turn runs. Showing
the selector beside the caller script used 799, and invoked the exact pinned
check in both orders. Merely listing the name in the system prompt yielded
zero named comparisons. None of the three interfaces installed the reference
within two turns. These figures measure probe use on one constructed pair.

Add `candidate-ensemble-source` to the experiment's `strategies` to give the
synthesizer both complete editable file sets in its first turn. Candidate 1
contains the full source. Candidate 2 contains the full files or exact edits
against candidate 1, whichever serializes smaller. Both must fit the existing
24,000-byte candidate payload limit. A partial or oversized pair uses the
bounded previews. Completed trial details and interrupted synthesis traces record
`candidateHandoffMode` as
`complete-source` or `summary-fallback`.

In either ensemble, `read_candidates` reads both original candidate snapshots
in one turn while preserving the refiner's working tree. Supply editable paths,
for example `["worker/example.ts:40-55"]`, and an empty `query` for source.
A literal query searches the requested ranges in both candidates. Each source
range returns up to 60 lines and the combined observation is limited to 24,000
UTF-8 bytes. Candidate reads leave the required `compare` probe outstanding.
A partial candidate inherits omitted editable files from the starting workspace;
installing it restores that complete snapshot.

Both strategies use the same workers, comparison probe, turn cap and ledger.
Running both strategies generates independent candidate pairs. To isolate the
handoff effect, replay the same saved candidates into both synthesis arms with
identical tool and generation limits. Grade the submitted files independently.

To measure the contribution of a second model, compare
`candidate-ensemble-source` with `candidate-ensemble-claude-source`. The
control uses the pinned Claude Sonnet 5.5 for both independent proposals and
for synthesis. It changes only the first worker in the complete-source
workflow. Add `claude` as the single-workspace control. Give all arms the
same tasks, number of trials, turn allowance, wall-clock limit, and spending
caps. Compare actual spend, elapsed time, and hidden-test outcomes per task;
equal caps can produce different realized costs. Select these strategies in
the `config.strategies` passed to `runExperiment`.

Pass `gradeCandidates: true` to `runExperiment` to grade each original
proposal after the refiner submits its final files. The hidden verifier runs
once per distinct file set per trial, reusing the final result for an exact
match. Trial details record `candidateGrading` with each proposal's verdict
and whether it matches the submission. An invalid, interrupted, or
count-mismatched grade is unavailable. Parent grading adds local verifier work
after the reported trial latency. Only verdicts and identity matches are
added to the receipt.

After qualifying the original corpus, run the deterministic ensemble integration
fixture without calling providers:

```sh
FUSION_DOCKER_QUALIFICATION=/path/to/qualification.json node --test test/fusion-candidate-ensemble.test.mjs
```

The fixture uses the pinned historical repair, two independent sandboxes and a
fresh verifier. Ordinary unit-test runs skip this Docker-dependent fixture.

The final agent must run `compare` before submission. This executes one probe
against both original candidate snapshots in separate fresh sandboxes, returns
their bounded outputs, and records only pass/fail flags. It makes differential
behavior testing cheap enough to use during selection. The agent still owns
probe quality: a weak assertion does not establish that either repair is correct.

An isolated local execution failure records an error trial with zero score and
continues the remaining cases. An unknown API charge still stops the campaign.
Failure labels are allowlisted; raw errors and source are never persisted.


Provider stop reasons are checked before parsing an action. Refusals, truncated
or context-limited responses, paused tool turns, unknown stop reasons and empty
completions stop that trial. They retain settled usage and bounded labels. A
refused trial cannot continue through another worker or aggregator. A refusal
stops the campaign so another strategy cannot retry the affected task. Refusal notices are reported without storing provider text.
This benchmark does not automatically retry these states or switch providers.

Candidate selection receives bounded change previews, hashes and change locations,
not duplicate complete source files. Previews mark omitted bytes. The selector
can install either candidate and read its complete source, and paired probes
still execute the original candidate files in separate sandboxes.


### Hosted workload campaign

The `Benchmark Fusion workloads` workflow qualifies both corpora and runs the
same isolated agent harness on a hosted runner. `confirm_inference` defaults to
false. Paid execution requires the exact dispatch SHA and a complete experiment
JSON configuration, including prior usage and the cumulative cap. All eight
cases are preflighted together; the second corpus inherits the first corpus's
settled and reserved spend. The workflow shares the paid-benchmark concurrency
group and exposes provider credentials only to the inference step.

Artifacts contain qualification receipts, per-corpus measurements and a campaign
checkpoint. An interrupted corpus prevents the next corpus from starting. A
missing pre-inference receipt and malformed accounting are distinguished; corrupt
accounting conservatively reserves the current corpus's full allowance.

The hosted campaign enforces a starting ledger floor of $34.697983 from the
preceding experiments. Supply any later incurred costs as a higher
`priorCostMicros`; never reuse the floor after a paid run. The floor is not a
shared billing ledger or protection against separate concurrent operators.

HTTP failures retain only an allowlisted provider error type and a diagnostic
hint such as `credit_balance`, `structured_output`, or `unknown`. Raw error text
is discarded because it can echo request content. A hint is not proof that an
attempt was unbilled: its reservation remains charged to the campaign until
accounting is reconciled. No HTTP failure triggers an automatic retry.

### Resource and admission follow-up tasks

`benchmarks/fusion/resource-holdout-workloads.json` adds two real regression
tasks for follow-up evaluation: bounded grant-usage aggregation and deferred
MiniMax Music credential prefetch. Each pins the actual parent and repair commit.
The model can edit only the named production module.

The usage task includes a real workerd cursor-read assertion as well as response
semantics; returning the right error after scanning the full range is insufficient.
The Music task checks the original runtime suite before replacing acceptance
files, then exercises both native and workerd admission behavior with synthetic
credentials. Qualify both broken and repaired revisions before inference.

These tasks are unused by benchmark models when introduced. Record their first
exposure before inference; later tuning must treat them as development data.
Do not pool their outcomes with earlier repeated tasks as one unchanged protocol.

Sandbox dependencies resolve from the read-only image, so native esbuild and
workerd tools can run without making editable source executable. Workload images
include the public root certificates bundled with Node for workerd startup. The
container still has no network, host mounts, elevated capabilities or writable
dependency tree. Run the native fixture smoke check with `FUSION_NATIVE_IMAGE`
set to the immutable qualified image ID.


### Public verification before compilation

Caller-side workflows can use `verifyPublicCandidate` from
`scripts/fusion-public-verification.mjs` to run public tests before compiling.
The caller supplies its isolated sandbox, test runner, compiler and qualified
expected test count. Only a valid, passing run with exactly that count and no
skips reaches the compiler. A rejected test run returns `compiler.passed: false`
and `compiler.skipped: true`; this means unexecuted, not a compiler failure.
Every accepted candidate still requires successful compilation. The helper
closes the sandbox after either path and propagates checker and cleanup errors.

An optional `precheck(opened)` can run a cheap public smoke probe before the
full test suite. The caller must bound its execution and use the same untrusted
execution permissions as the full tests. Only `{ passed: true }` proceeds;
failed or malformed results skip both later checks and cannot accept a candidate.
A successful precheck still requires the complete public test count and compiler
gate. Freeze the probe and its budget in the experiment protocol and keep the
probe visible to every model arm. Early rejection timing is not evidence of
end-to-end savings until a live comparison confirms it.

To reuse checks for behavior that already works, create a qualified preservation
precheck before model dispatch:

```js
import {createPreservationPrecheck, verifyPublicCandidate} from '../scripts/fusion-public-verification.mjs';

const precheck = createPreservationPrecheck({
  testsSha256: frozenSuite.sha256,
  expectedTests: frozenSuite.count,
  baseline: originalReceipt,
  reference: referenceReceipt,
  test: opened => runPreservationTests(opened, frozenSuite),
});
const checked = await verifyPublicCandidate({...verificationOptions, precheck});
```

Each preservation receipt must contain `testsSha256`, `valid`, `passed`, `tests`,
`failed`, `skipped` and `cancelled`. The original and reference implementations
must both pass the exact frozen suite with no skips or cancellations. Candidate
receipts must identify that same suite and complete every expected test;
contradictory or incomplete receipts throw instead of becoming ordinary test
failures. A complete failing candidate receipt stops the full task checks and
compiler. A passing preservation suite still requires both later gates.

These are caller-owned native receipts, not model verdicts. The runner must bind
`testsSha256` to the test bytes it executes and retain its source, execution and
cleanup evidence. This helper validates the receipt contract; it does not run
tests or establish their provenance. Adding checks after observing a candidate
is development work, not a fresh benchmark result.

Pass the helper's qualified `runtimePassed` and `compiler.passed` to the
caller-side verified workflow as `runtimePassed` and `compilerPassed`,
respectively. Do not use the raw `tests.passed` flag; it omits count, validity and
skip checks. Keep the original full
acceptance suite after the workflow. This helper is opt-in and changes no production routing defaults.
