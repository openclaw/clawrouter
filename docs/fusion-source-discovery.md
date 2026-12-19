# Source discovery before scoped Fusion repairs

`SourceDiscovery` in `scripts/fusion-source-discovery.mjs` provides read-only
tools for choosing worker files from a caller-verified base snapshot. It does
not require known edit paths, call a model, execute repository code, or modify
files. Supply only base-revision text files. Keep evaluator patches, added tests,
reference paths and recorded outcomes outside this input.

```js
const discovery = new SourceDiscovery({files: baseFiles, sourceRevision});
const candidates = discovery.execute({action: 'search', query: 'Parse'});
const context = discovery.execute({action: 'read', selectors: ['src/parser.go']});
const selection = discovery.execute({
  action: 'select',
  editPaths: ['src/parser.go'],
  readOnlyPaths: ['src/parser_test.go'],
  selectors: ['src/parser.go:1-100', 'src/parser_test.go'],
});
```

The caller supplies the issue text to its discovery model and relays these tool
results. Model calls still need the existing transport's pricing, reservations,
timeout and usage settlement. This helper's byte ceilings are source-content
bounds, not complete wire-request cost estimates.

Supported actions:

- `list`: optional path prefix, result offset and limit. Returns sorted file
  paths, byte sizes and source hashes, with a next-page offset.
- `search`: a nonempty literal query, result offset and limit. Searches the full
  supplied snapshot and returns each matching file's first matching line. It is
  case-sensitive and does not accept executable patterns. Optional `mode: 'lines'`
  returns every matching line with source `content`, line number and read-only
  marker. Its offset counts matching lines, including multiple hits in one file;
  `totalMatches` and `nextOffset` describe pagination. Matches are literal text,
  including comments and strings; they do not establish semantic symbol binding.
- `read`: at most three paths and twelve selectors, with an optional page size
  up to 400 lines. Selectors use `path` or `path:start-end`. This reuses the
  existing bounded source viewer. Oversized output fails so the caller can ask
  for a narrower range.
- `select`: up to eight existing edit paths and twelve read-only paths. Optional
  selectors bind nonoverlapping source windows, at most three per file. Every
  selected path must have a view; no view may name an unselected file.

Set `caseSensitiveSearch: false` when constructing `SourceDiscovery` to match
literal content without case sensitivity, for example `selectRun` against
`SelectRun`. The same option is available on `runGatewaySourceDiscovery`,
`runGatewayReviewContext` and `runGatewayReviewPlan`. Gateway prompts describe
the selected behavior, and the discovery receipt records the opt-in. Returned
source text, hashes and line numbers retain their original values. Path-prefix
listing remains case-sensitive, and queries remain literal rather than regular
expressions. The default stays case-sensitive.

By default a session permits twelve attempted actions, 16 KiB per result and
64 KiB of selected source. A successful selection closes the session. Its
immutable result includes the base revision, deterministic manifest hash, full
original-file hashes, selected paths and source windows. Use those fields to
construct a scoped worker roster, while keeping the original complete files
for anchored-edit validation. The worker adapter remains responsible for
enforcing edit/read-only roles and its own input limits.

`receipt()` returns action kinds and input/output hashes, without raw queries or
source text. The helper makes an immutable copy of the supplied strings; later
mutations to the caller's file array cannot change discovery results. It does
not authenticate the claimed Git revision or isolate an incorrectly supplied
snapshot. Creating new files is outside this existing-file selection helper.
Empty files appear in listings but cannot supply anchored read/edit windows.
Window line counts and byte accounting use the same line representation as the
anchored worker, including original line endings and excluding a phantom final
line after a trailing newline.

Validation: `node --test test/fusion-source-discovery.test.mjs`.

List and search matches include `totalLines`, using the same line boundaries as
reads and anchored edits. Bound explicit ranges by that count; a bare-path read
starts at the beginning without guessing the file length. Empty files report
zero lines and remain unavailable for anchored selection.

Invalid selector errors can carry `selectorHints` for up to three known files:
their exact paths, `totalLines` and read-only status. No source content or
unknown input path is included. The gateway fits these hints within
`maxResultBytes` and explains how to request a bare-path read. It does not clamp
a range or execute a corrected request automatically. The rejected action
still consumes a turn; the model must choose its next action explicitly.

## Authored task hints for gateway discovery

`runGatewaySourceDiscovery` defaults to issue-only input. Set
`taskHints: 'include'` to project an optional string `modelInput.hints` alongside
the issues. This is separate from the dataset decoder's opt-in; enable both
when using the [hint-aware dataset mode](fusion-independent-task-inputs.md#authored-task-hints).

Missing or blank hints add no prompt field. Other hint types fail before any
reservation. Hints share the existing prompt, turn and spend limits and remain
task data under the read-only discovery protocol. Success and failure receipts
record `taskHints: 'include'` and `taskHintsSha256`, never the raw hint text.
Register this input mode before inference; evaluator patches, hidden test names
and outcomes remain outside the input allowlist.

## Public requirements for gateway discovery

`runGatewaySourceDiscovery` accepts optional `publicRequirements: string[]` when
source selection must satisfy an explicitly declared product interface as well
as the original issue. The issue allowlist stays unchanged. Requirements appear
in a separate message as task data, without changing the discovery protocol or
read-only restrictions.

```js
await runGatewaySourceDiscovery({
  // Existing source, transport, pricing, budget and issue inputs.
  ...options,
  publicRequirements: ['Expose one public registration function; preserve default behavior.'],
});
```

The list is limited to 16 nonempty strings, 2 KiB per string and 8 KiB combined
UTF-8 text. It shares the existing full prompt, turn and spend limits. Invalid
input fails before reservation or dispatch. An omitted or empty list preserves
the existing request shape. The snapshot cannot change during a run.

Successful results and failure receipts record only `publicRequirementsCount`
and `publicRequirementsSha256`, never raw requirement text. The caller must
freeze and disclose the requirements before an experiment. This explicit field
is for public acceptance criteria; it does not authorize forwarding canonical
patches, hidden test names or evaluator outcomes.

## Localizing a current candidate

`runGatewayCandidateLocalization` from
`scripts/fusion-gateway-candidate-localization.mjs` runs the same accounted
read-only discovery against a verified current candidate. It returns repair
`targets` containing `path` and `sourceWindows`; it neither edits code nor
accepts a candidate.

Pass the original `modelInput.baseCommit` as lineage, complete editable
candidate `files`, their current `expectedDigests`, and the original
`task.editPaths`. Optional `contextFiles` are always read-only. Candidate and
context paths must be distinct. The result binds the current candidate hashes
separately from the original revision, so it does not claim the candidate is
an unchanged Git tree. Inputs are snapshotted before asynchronous work.

```js
const publicFeedback = 'Public verification failed: expected the saved origin field.';
const localization = await runGatewayCandidateLocalization({
  transport, pricing, ledger, trialId: 'locate-repair', model: plannerModel,
  modelInput, task, files: candidate, expectedDigests: candidateDigests,
  contextFiles, publicFeedback,
  maxTurns: 3,
});
return {
  valid: true, passed: false, assertions: expectedTests,
  workerRepairs: localization.targets.map(target => ({...target, feedback: publicFeedback})),
};
```

The default is three discovery turns. `publicFeedback` must be nonempty and at
most 2 KiB. Supply public observations only; hidden test outcomes and reference
patches must not enter this input. Existing prompt, response, selected-source,
deadline, cancellation and ledger limits apply. The complete supplied sources
are capped at 512 KiB by default. An invalid hash or colliding path fails before
any model call.

Use the targets only for the candidate that produced them, with
`workerRepairSource: 'candidate'`. Re-localize after edits move line positions.
The normal repair path still checks edits against full-file hashes and verifies
the complete candidate.

Planner calls have their own `costMicros`, attempts and usage receipts. If
localization runs inside a repair verifier, include that planner cost alongside
the repair result's model cost; the shared ledger accounts for both. A repair
result alone does not include arbitrary model calls made by its verifier.
Failures retain a hash-only candidate binding in `error.localization`; existing
discovery evidence and unknown-charge reservations remain intact. Successful
discovery evidence is also retained if the final handoff fails. This API changes
no routing default and promises no quality or cost improvement by itself.

## Fitting read pages to the result budget

`SourceDiscovery` and `runGatewaySourceDiscovery` accept
`fitReadResults: true`. A read that exceeds the configured result-byte limit
then reduces its page length locally until the complete JSON result fits.
It preserves whole source lines and the requested start position. The result
includes each view's actual `endLine` and, when that requested range remains
incomplete, `nextLine`. `truncated` and `totalLines` retain their normal meanings.
No extra model call or discovery action is consumed by fitting.

The generic discovery default remains strict rejection. Candidate localization
enables fitting by default; pass `fitReadResults: false` to keep strict behavior.
The discovery receipt records enabled fitting. A single source line or the
combined view metadata can still exceed the budget, in which case the read
fails rather than silently cutting text. Selected-source and full-prompt limits
remain separate and unchanged.

## Explicit discovery call budget

Set `includeCallBudget: true` on `runGatewaySourceDiscovery` to tell the model
how many calls remain, counting the current request. Each request contains one
current `discoveryBudget` with `remainingModelCalls`, `finalCall`,
`maxSelectedBytes` and `maxWindowsPerFile`. Old budget messages do not accumulate
in conversation history. The complete request still shares the prompt-byte
limit and existing reservation checks.

The guidance asks the model to reserve its final call for selection. It does
not force a selection, grant extra calls, or relax source validation. Success
and failure receipts record `includeCallBudget: true` when enabled. Generic
discovery keeps its previous default; candidate localization enables this
guidance by default and accepts `includeCallBudget: false` to opt out.

## Incomplete model responses

A settled incomplete response still throws `discovery_response_incomplete`.
Its `error.discovery.responseDisposition` distinguishes `truncated`,
`context_limit`, `paused`, `unknown_stop`, `empty`, or malformed `complete`
responses; an unrecognized transport disposition becomes `null`. Usage receipts
and settled costs remain attached. Raw partial content and provider finish
strings are never copied into this field.

This is evidence for the caller's frozen fallback policy, not an automatic retry.
For example, a caller may handle settled `truncated` output within its remaining
call budget. Refusals and unknown-charge transport failures do not receive this
hint; their existing stop and reservation behavior remains unchanged.

## Provider output-token field

Fusion callers continue to supply `max_completion_tokens`. For an endpoint whose
request contract requires `max_tokens`, construct its `createGatewayTransport`
with `outputTokenField: 'max_tokens'`. The transport sends exactly one output
limit field. Its prepared token limit, byte count and request hash describe the
actual transmitted request. The default remains `max_completion_tokens`.

Select this option from the provider endpoint contract; the transport does not
infer it from a model name. It changes no model, route, output allowance or
retry behavior. A caller-supplied `max_tokens` field is still rejected so two
competing limits cannot enter the neutral request.

## DeepSeek cache accounting

The catalog estimator accepts DeepSeek's documented `prompt_cache_hit_tokens`
and `prompt_cache_miss_tokens` as a pair. They must sum to `prompt_tokens` and
agree with `prompt_tokens_details.cached_tokens` when that duplicate is present.
The cache hit count is charged once. Missing, malformed or conflicting aliases
remain unqualified; other providers do not inherit this interpretation.

The numeric counters are also retained in discovery usage receipts. See the
[DeepSeek response schema](https://api-docs.deepseek.com/api/create-chat-completion/)
for the inclusive prompt total and duplicate cached-token fields.

For cache-neutral comparisons, clear both reported hit counts and set
`prompt_cache_miss_tokens` to the inclusive prompt total. Clearing only one of
the duplicate hit counters correctly fails the consistency check.

## Splitting long selection ranges

`SourceDiscovery`, `runGatewaySourceDiscovery`, `runGatewayReviewContext` and
`runGatewayReviewPlan` accept `splitSelectionWindows: true`. An explicit
selection such as `src/edit.go:1-456` becomes adjacent `1-400` and `401-456`
windows. No lines are dropped or added. This only applies to `select`; `read`
ranges still stop at 400 lines. The default remains strict rejection.

The existing three-window-per-file, 24-selector, overlap, protected-path and
selected-source byte limits still apply after splitting. Bare whole-file
selectors retain their existing behavior. Increasing `maxSelectedBytes`, when
needed, is a separate caller decision. The receipt records the enabled option,
the original request hash, and a `normalizedInputSha256` when splitting occurs.
This saves a repair turn for a valid source selection; it does not grant another
model call or establish any model-quality gain.


### Final-call path menu

Set `finalSelectionMenu: true` on `runGatewaySourceDiscovery`, or
`discovery.finalSelectionMenu: true` in a scoped CLI job, to repeat exact paths
from successful list, search and read results on the final discovery call.
The menu includes line counts and read-only flags. It offers at most 64 of the
most recently observed files and shrinks to the remaining prompt-byte budget
without removing history. It is omitted when no entry fits.

The menu is guidance: selection validation and call limits stay the same.
Misspelled paths still fail, and read-only files cannot become editable.
Receipts record the included count, omitted count and a hash of included entries;
they do not add source text. This option is off by default. A menu can reduce
copying mistakes, but does not establish a benchmark improvement.

## Locate a Python error from an executed reproducer

The local benchmark helper searches a caller-verified source snapshot for the text of a public exception. It ranks raising functions by distinct matching five-word phrases from literal strings and module-level message bindings. It includes the raising method, relevant bindings and nearby direct call sites in up to three source windows. Its defaults are 80 lines and 65,536 UTF-8 source bytes. Pass the same `maxSelectedBytes` to the helper and the native selector when using a custom allowance. It returns no selectors when there is no matching raise, a tie between functions, or the raising statement exceeds either allowance.

```js
import {locatePythonDiagnostic} from '../scripts/fusion-python-diagnostic-windows.mjs';
import {SourceDiscovery} from '../scripts/fusion-source-discovery.mjs';

const policy = {files, sourceRevision, readOnlyPaths};
const found = locatePythonDiagnostic({...policy, message: publicException});
if (found.reason === 'matched' && editablePaths.includes(found.path)) {
  const discovery = new SourceDiscovery(policy);
  const selection = discovery.execute({
    action: 'select', editPaths: [found.path], selectors: found.selectors,
  });
  // Pass the selection and the same policy to createDiscoveryRepairPlan.
}
```

The helper runs Python 3 locally and parses source as syntax. The returned hashes identify the source revision, manifest, policy and matched file. The caller owns which paths a worker may edit. Name matching identifies possible callers; dynamic dispatch, messages assembled at runtime and external dependencies can leave the result empty. In the [Skrub comparison](https://github.com/openclaw/clawrouter/pull/2141), the three returned windows exposed the difference between finding the error string and seeing how the wrappers handled its return value.

### Use a Python traceback

Pass `frames` from an executed reproducer on the same source snapshot, in Python's outermost-to-innermost order. Each frame supplies a repository-relative `path` and one-based `line`. For example, an evaluator can collect these from `traceback.extract_tb(error.__traceback__)` and convert filenames under the evaluated checkout to relative paths. Supply the observed `message` even when it is empty.

```js
const found = locatePythonDiagnostic({...policy, message: error.message, frames: error.frames, maxLines: 44});
if (found.evidence === 'traceback') {
  const editPaths = found.paths.filter(path => editablePaths.includes(path));
  const readOnlyPaths = found.paths.filter(path => !editablePaths.includes(path));
  if (editPaths.length) {
    const selection = new SourceDiscovery(policy).execute({
      action: 'select', editPaths, readOnlyPaths, selectors: found.selectors,
    });
    const plan = createDiscoveryRepairPlan({
      ...policy, selection, workerModel, readOnlyContext: 'selected-windows',
    });
  }
}
```

The helper accepts up to 1,024 input frames. It takes the innermost three distinct in-snapshot Python locations and skips external frames by exact path. It includes the frame lines first, then grows context around them in rounds within the shared line and UTF-8 byte limits. Overlapping lines count once. Traceback matches include `paths`, `sourceHashes` and native selectors. Single-file matches also provide `path` and `sourceSha256`. A missing in-snapshot frame falls back to message search. A selected frame outside the supplied file, unsupported bare-CR line endings, or a budget too small to include all selected frame lines yields an empty selection with a reason.
