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
rewritten or relocated.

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
