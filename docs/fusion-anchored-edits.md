# Source-anchored Fusion edits

## Combine edits with a caller-supplied verifier

`mergeVerifiedEdits` from `scripts/fusion-verified-edit-union.mjs` combines
complementary anchored edits without asking another model to rewrite the whole
answer. This is an experimental caller-side operator. It does not change
`clawrouter/fusion` routing or execute tests in the Worker.

```js
import { mergeVerifiedEdits } from './scripts/fusion-verified-edit-union.mjs';
import { anchoredSources } from './scripts/fusion-anchored-edits.mjs';

const presented = anchoredSources(task, originals);
const expectedDigests = Object.fromEntries(
  presented.map(({ path, sha256 }) => [path, sha256]),
);

const merged = await mergeVerifiedEdits({
  task,
  originals,
  expectedDigests,
  candidates: [
    { id: 'first', costMicros: 100, edits: firstEdits },
    { id: 'second', costMicros: 200, edits: secondEdits },
  ],
  verify: async files => (await runPublicTests(files)).passed,
  maxVerifications: 12,
});
```

Retain `expectedDigests` when presenting the source to the models, before
generating candidates. Never recompute them from a later source reread or take
them from model output. All candidates must contain valid edits against those
same original files. Missing digests, changed files (including unedited lines),
and mismatched inventories fail before any verifier call.

The helper snapshots its inputs and verifies each complete candidate, then chooses
the cheapest passing base. Equal costs use lexical candidate IDs. Other
candidates contribute edits in the supplied candidate and edit order. Each
addition must be non-overlapping, remain within the existing anchored-edit
limits, and pass the verifier before it is retained. Donor edits are never
rewritten or relocated. A replacement identical to its anchored source is validated
with the full candidate, then omitted from composition. These donor decisions
have status `unchanged` and retain their original edit index. They consume no
additional verifier calls or contributor credit. A passing unchanged base can
therefore have a `baseId` and an empty `contributors` array.

`maxVerifications` counts verifier calls, including complete candidates. It must
cover the candidate count and cannot exceed 128; at most eight candidates are
accepted. Exhausting the budget returns the last passing selection with
`budgetExhausted: true`. If no complete candidate passes, `baseId` and `files`
are `null`. `decisions` records accepted additions, rejected additions, overlaps
and edit, payload or file limits. Verifier exceptions and non-boolean verdicts
abort the operation. The helper performs no model calls or billing settlement.
The caller owns verifier timeouts and resource limits.

Use one consistent cost basis for all `costMicros` values. Supply a real public
test verifier, and run held-out tests only after selection is fixed. Passing a
partial verifier does not establish correctness. This operator needs prospective
evaluation against direct models and same-model controls before any production
quality or cost claim.

### Try a complete union without a passing draft

Set `tryUnionWithoutBase: true` on `mergeVerifiedEdits` or
`runEditUnionWorkflow` to try one additional candidate when every complete
draft fails the public verifier. The default remains `false`.

This path combines all supplied edits in their original order, deduplicates
identical edits, and requires distinct contributions from at least two drafts.
Conflicting edits or combined edit, payload and file limits reject the union
before verification. The helper does not search subsets, rewrite edits, or make
another model call. The single union verification counts against
`maxVerifications`; an exhausted budget returns no candidate.

An accepted union has non-null `files`, `baseId: null` and
`unionAttempt.status: 'accepted'`. Inspect `files` to determine whether there is
a selected candidate; a null `baseId` alone no longer means failure when this
option is enabled. `unionAttempt` also records rejection reasons and the draft
IDs contributing distinct edits. With a passing original draft, the normal
base-and-donor algorithm is unchanged. This capability has focused contract
tests, not a demonstrated fresh benchmark gain.

## Generate a bounded candidate pool

`runEditUnionWorkflow` from `scripts/fusion-edit-union-workflow.mjs` connects
candidate generation to the merge helper. It is opt-in and does not replace the
existing early-exit workflow or change Worker routing.

```js
import { anchoredSources } from './scripts/fusion-anchored-edits.mjs';
import { runEditUnionWorkflow } from './scripts/fusion-edit-union-workflow.mjs';

const presented = anchoredSources(task, originals);
const expectedDigests = Object.fromEntries(
  presented.map(({ path, sha256 }) => [path, sha256]),
);
const result = await runEditUnionWorkflow({
  task,
  originals,
  expectedDigests,
  models: [
    { id: 'draft', model: draftModel, maxCostMicros: draftMaximum },
    { id: 'adviser', model: adviserModel, maxCostMicros: adviserMaximum },
  ],
  budgetMicros: draftMaximum + adviserMaximum,
  invoke: generateAnchoredEdits,
  verify: async ({ files, signal }) => (await runPublicTests(files, signal)).passed,
  maxVerifications: 12,
  deadlineMs: 120000,
});
```

Cost fields are nonnegative integer micro-USD. The workflow admits one to eight
models. It validates every declared cost bound
against the model budget and checks all retained source hashes before invoking
any adapter. Each adapter receives its `id`, `model`, `maxCostMicros`, the frozen
`task`, numbered `sources`, and an `AbortSignal`. It receives no other candidate
or verifier feedback. Calls run sequentially and finish before merging begins.

Return `{ edits, costMicros }` from each adapter; `edits: null` explicitly means
no usable candidate. Such calls still count toward `result.costMicros`. A malformed
edit, cost outside its declared bound, callback error or cancellation stops the
workflow without a retry. `calls` records each completed valid receipt, while
`maximumCostMicros` is the sum of the declared model bounds. The other result
fields come from `mergeVerifiedEdits`. Optional `onStep` callbacks receive only
completed-call metadata: `id`, `model`, `costMicros`, and `usable`.

The caller must calculate conservative bounds and perform authoritative budget
reservation and settlement inside `invoke` before and after provider dispatch.
The wrapper validates declarations; it does not implement a billing ledger.
After an error or cancellation, the caller's ledger remains authoritative,
including unfinished or uncertain provider charges. Adapters and verifiers must
honor the supplied signal to stop underlying work; the workflow's deadline only
bounds how long it waits. Verification costs and resources are separate from
`budgetMicros`; bound them using `maxVerifications` and the caller's verifier.

Run hidden acceptance tests only after this workflow returns. The
[evaluation report](fusion-edit-union-evaluation.md) describes one repeatable
development gain and a separate source where fusion added no quality benefit.

## Anchored edit format

`scripts/fusion-anchored-edits.mjs` is an opt-in caller-side edit format for
repeated source snippets. Each edit supplies `path`, one-based `startLine`,
nonempty `search`, and `replace`. The search starts at the beginning of that
line, including any indentation, and must match the original text exactly.
By default, no end-line arithmetic or global match selection is needed.

Use `anchoredSources(task, files)` to present numbered originals and SHA-256
digests. Retain those digests in trusted caller state. Use
`createAnchoredEditSchema(task)` for structured output, then pass the original
files, retained digests, and parsed edits to `applyAnchoredEdits`. Never derive
the expected digests from a model response or recompute them from changed files.

To send selected source lines, pass inclusive windows in the frozen caller
configuration:

```js
const context = anchoredSources(task, files, {
  windows: {
    'src/a.js': [
      { startLine: 10, endLine: 30 },
      { startLine: 80, endLine: 95 },
    ],
  },
});
```

Each selected file requires at least one window. Windows must be ordered,
nonoverlapping, and within the original file. Unlisted files remain complete.
Selected files retain their full-file SHA-256 digest and original line-number
prefixes, and include `lineCount` and `windows` metadata. Tell the model that
omitted lines still exist. Pass the complete originals to `applyAnchoredEdits`;
windows reduce prompt context without changing edit validation or acceptance
tests. Choosing enough context remains the caller's responsibility.

All ranges refer to the same frozen originals. The helper rejects stale source,
unknown paths, mismatched anchors, overlapping ranges, and oversized edits before
returning new files. Unedited files remain in the output. Empty searches and
standalone insertions are unsupported; replace a nonempty neighboring span to
insert text. Callers must still run their full acceptance verifier.

A caller can explicitly allow a misplaced line number to resolve to a unique
exact search in the same original file:

```js
const replacements = applyAnchoredEdits(task, files, digests, edits, {
  relocateUniqueSearch: true,
});
```

This option applies only when the supplied anchor does not match. The search
must occur exactly once in that file and start at a line boundary. It does not
change the search or replacement text. Ambiguous, absent, or partial-line
matches still fail. A correct explicit anchor can still select one of several
identical snippets. Source hashes, declared paths, size limits, and overlap
checks remain required. Keep the option in the frozen caller configuration and
run the same acceptance tests after applying it.

When passing reconstructed files through `normalizeReplacements`, the combined
UTF-8 source limit is 65,536 bytes by default. A trusted caller can set
`task.maxReplacementBytes` to a positive integer up to 262,144 bytes before
generating the request. This lets a small edit to a larger original file reach
verification. Include the limit in the frozen task definition; model output
cannot select or raise it. The limit covers all returned files together,
including unchanged files, and does not change test or acceptance requirements.

This helper does not change the existing edit format or Worker routing. It has
unit coverage for ambiguous snippets and edit integrity; it has no model-quality,
cost, latency, or production qualification. Evaluate it in a separately frozen
study instead of changing the format of an in-progress experiment.


### Recovering a pair of files

For a task with exactly two editable paths, set `tryFilePairsWithoutBase: true`
in `runEditUnionWorkflow` to try file combinations after every complete draft
fails public verification. Each file can come from its original source or from
one complete draft. The workflow tries combinations in order of the summed
generation cost of the distinct contributing drafts. Ties follow path and
candidate order. All generated drafts are still charged to the workflow.

The first combination that passes the existing verifier is returned with
`filePairAttempt.status` set to `accepted`. The shared `maxVerifications` limit
includes the original draft checks. Exhaustion returns no files. Choose one
recovery option per run. Verify the selected source on held-back tests before
using it outside the benchmark.

### Search pairs of complete candidates

Set `tryCandidatePairsWithoutBase: true` on `runEditUnionWorkflow` to try pairs when every individual worker fails verification. By default, the workflow considers pairs in input order and applies both workers’ edits against the same original files. It skips overlapping or oversized edits and programs with file contents it has already checked. The first passing pair reports both contributors.

This mode shares the existing `maxVerifications` limit with individual checks and requires no additional model calls. Choose one recovery mode per run. Whole-pool union and two-file recovery remain available for callers with those contracts.

With a tight verification budget, a caller with individual public test outcomes can set
`candidatePairOrder: 'public-coverage'` as well. Return a plain object with the
same nonempty set of named boolean checks on every call, including calls for a
combined patch. A patch qualifies when every check passes.

```js
const result = await runEditUnionWorkflow({
  ...options,
  tryCandidatePairsWithoutBase: true,
  candidatePairOrder: 'public-coverage',
  verify: async ({ files }) => {
    const { serializes, roundTrips } = await checkPublicBehavior(files);
    return { serializes, roundTrips };
  },
});
```

When every individual fails, the workflow tries pairs in descending order of
how many distinct checks at least one member passed. Ties retain roster order.
A pair can lose behavior that either member preserved, so the verifier always
runs on the materialized combination before acceptance. Keep hidden grades out
of this callback. Input-order mode keeps its boolean verifier contract.

On the [monitor fixture](../benchmarks/fusion/fixtures/swe-rebench-aind-monitor/README.md)
and the [pyfakefs adapter fixture](../benchmarks/fusion/fixtures/swe-rebench-pyfakefs-ownership/composition/README.md),
the three-worker rosters contained two Astra patches and one DeepSeek patch.
With four verifier calls, input order found the passing Astra combination in
three of six roster orders on each issue. Public-check ordering found it in all
six. With six calls both policies recovered it in every order. These are two
known repairs with fixed model outputs. Generalization to fresh issues and the
cost of running a complete suite versus a fail-fast verifier remain unmeasured.
