# Compose file-scoped worker edits

`composeScopedEdits` combines one worker per editable file, then verifies the complete task once. Each worker can return an incomplete solution for the overall task: its edits only need to stay inside its assigned file. This supports complementary work that cannot seed `mergeVerifiedEdits`, which starts from an already-passing candidate.

Capture the original source digests before dispatching workers. Pass the same originals and digests back when composing:

```js
import {anchoredSources} from '../scripts/fusion-anchored-edits.mjs';
import {composeScopedEdits} from '../scripts/fusion-verified-edit-union.mjs';

const expectedDigests = Object.fromEntries(
  anchoredSources(task, originals).map(({path, sha256}) => [path, sha256]),
);
// Dispatch workers against these originals, each restricted to one file.
const result = await composeScopedEdits({
  task,
  originals,
  expectedDigests,
  workers: [
    {id: 'case-worker', path: 'convert.go', edits: caseEdits},
    {id: 'range-worker', path: 'translate.go', edits: rangeEdits},
  ],
  relocateUniqueSearch: true,
  verify: files => verifyCompleteTask(files),
});
```

`verifyCompleteTask` must return a boolean for the whole combined patch. The caller owns isolated execution, deadlines, cancellation and model-call budgets. This helper makes no provider calls.

Every editable file needs exactly one worker, with a unique ID. Worker order does not matter. `edits: []` means no change; `edits: null` means a rejected or missing worker output. Missing output returns `incomplete-workers` without verification. More than eight combined edits returns `edit-limit`. Invalid ownership, source hashes or anchors throw before verification.

Relocation is disabled by default. Enable it only when admission used the same unique-search relocation policy. All edits still apply to the frozen originals, and overlapping edits remain invalid.

The helper returns usable `files` and `edits` only after verification succeeds. `contributors` contains workers whose files actually changed; no-op edits do not earn contribution credit. Failed verification returns no files. Callback errors and invalid verdicts propagate without retry. Inputs and verification arguments are copied so callback mutation cannot alter the result.

This is a caller-side opt-in primitive. It does not select models or change Worker routing or deployment defaults.
