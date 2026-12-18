# Recover a verified subset of proposed edits

`selectVerifiedEditSubset` can recover a usable artifact when a complete, source-valid edit proposal fails verification. It only removes supplied edits; it neither generates code nor calls a model. This is opt-in and changes no Worker or routing defaults.

```js
import {selectVerifiedEditSubset} from '../scripts/fusion-verified-edit-subset.mjs';

const result = await selectVerifiedEditSubset({
  task,
  originals,
  expectedDigests,
  edits,
  verify: verifyPublicTests,
  maxRemovedEdits: 1,
  maxVerifications: 32,
});
```

The complete proposal is validated against caller-retained source digests before any verifier call. Invalid anchors, overlapping edits, mismatched digests and invalid payloads throw; they are not salvaged by dropping the malformed edit. The verifier receives a copy, and must return a boolean. Exceptions propagate without retry.

A passing full proposal returns immediately. Otherwise the helper tries nonempty proper subsets, keeping the most edits first and enumerating retained indices lexicographically. It selects the first passing subset, without consulting hidden results. The default permits removing one edit; `maxRemovedEdits` is bounded from 0 to 7. `maxVerifications` is bounded from 1 to 128 and includes the full-proposal check.

The result contains `files`, `retainedIndices`, `attempts` and `budgetExhausted`. A failed search returns null files and indices. `budgetExhausted` means the callback limit prevented an untried subset; it is false when all allowed candidates failed or a passing result was found. No empty edit set is accepted as a repair. Callers own deadlines, cancellation, model charges and the cost of their verifier callback.

Use public verification to select, then independent hidden or broader tests to evaluate the selected artifact. Public success can overfit an incomplete test suite, especially when many subsets are tried. Keep the search bounded and qualify its behavior on the intended task distribution.

Use the optional [workflow recovery hook](fusion-workflow-recovery.md) to try this search before a model fallback.

## Roll back an inherited source change

A repair can inherit a bad change from its input draft. Removing edits from
the latest response cannot remove that older change. The offline
`benchmarks/fusion/rollback-hunk.py` tool compares one upstream file with the
complete repaired file and lists independently reversible Git hunks.

```sh
python3 benchmarks/fusion/rollback-hunk.py parent/internal/re.js draft/internal/re.js
python3 benchmarks/fusion/rollback-hunk.py parent/internal/re.js draft/internal/re.js \
  --restore "$hunk_id" > candidate-re.js
```

Use a hunk ID from the first command. The ID binds the two source hashes and
the hunk coordinates. The second command writes the complete candidate file
to stdout. Give the verifier that candidate together with the other draft
files. Each proposal starts from the same complete draft. Run the public
checks before selecting a proposal, then grade the selected source separately.
The tool needs Python 3 and Git. Each input must be a UTF-8 source file of at
most 256 KiB. Git uses three context lines, so nearby changes may form one hunk.

On one node-semver development task, 46 applicable subsets of the two
workers' newest edits yielded no public pass. Four resulting drafts tied at
15/17 on the public examples. Trying one parent-relative rollback at a time
produced 18 proposals and recovered two drafts. Both passed 17/17 public,
36/36 development and 72/72 transfer examples plus both updated package
suites. The tool reproduced every proposal byte for byte with zero model
calls. The two repairs differed only in indentation. Both still misread
`1.2.3alpha` as a prerelease in strict mode on a later check. This result
supports local recovery on the measured cases. The mixed-model input added
no observed advantage over the Luna-only input.

## Observed recovery

On the four saved Sol proposals from the [known TOML case](fusion-same-model-controls.md), the full proposal and first two proper subsets failed public verification. Keeping indices `[0, 2, 3]` passed. All four selected outputs then passed the full 921-test suite, with 2,777 terminal test events and the original NaN fuzz-seed skip. The default one-edit-removal setting reproduced those selections in a receipt-backed replay.

| Policy on those saved drafts | Full-suite successes | Original model cost |
| --- | ---: | ---: |
| Complete Sol proposal | 0/4 | $0.073198 |
| Verified Sol edit subset | 4/4 | $0.073198 |
| Earlier Luna/Sol edit union | 4/4 | $0.079449 |

This study made zero new model calls. It reused four full-proposal public checks and ran 16 new native invocations: twelve subset public checks and four selected full-suite checks. The original model costs above were already paid; the two Sol rows share the same calls and must not be added together. No end-to-end latency or total system-cost advantage was measured.

This changes the interpretation of the earlier same-model control. Under the add-only union operator, Sol/Sol pairs had no public-passing base. Subset selection can remove the damaging edit instead. The mixed-model result therefore does not establish an inherent need for another model on this case.

The [result data and output patches](fusion-edit-subset-results.json) preserve the frozen limits, attempted subsets, receipt hashes and default-API replay. It is one previously exposed case, selected after its earlier results were known. It does not establish generalization or production qualification. Raw receipts remain private; published hashes alone do not independently prove execution.
