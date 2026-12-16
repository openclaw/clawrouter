# Recover a blank line mismatch in Go imports

A valid repair can be rejected before testing when its import-block search includes a blank line absent from the original file. The [six-source study](fusion-broad-paired.md) retained four such strong-model outputs: their other edits matched exactly, but the import search did not.

`recoverGoImportBlankLines` offers an opt-in, caller-side recovery step. It changes only the search text and line coordinate needed to match the frozen original; the model's replacement and other edits remain unchanged. It is separate from normal edit admission and does not change the gateway or default matching behavior.

1. Obtain import-declaration byte ranges from a trusted Go parser over the exact frozen files. The included `scripts/fusion-go-import-regions.go` reads `{"files":[{"path":"file.go","content":"..."}]}` from standard input and returns file hashes and declaration ranges. Its input is bounded and it makes no network calls.
2. Pass those inspections, files, expected SHA-256 digests and the rejected edit batch to `recoverGoImportBlankLines`.
3. Apply the returned edits with the ordinary anchored-edit validator, then run the complete public verifier before accepting an artifact. Full evaluation remains separate.

```js
import {recoverGoImportBlankLines} from '../scripts/fusion-go-import-anchors.mjs';
import {applyAnchoredEdits} from '../scripts/fusion-anchored-edits.mjs';

const recovered = recoverGoImportBlankLines({
  files, expectedDigests, edits, inspections,
});
const candidate = applyAnchoredEdits(task, files, expectedDigests, recovered.edits, {
  relocateUniqueSearch: true,
});
```

Inspections belong to the trusted caller, not the model response. Hash binding detects stale source; it does not authenticate a caller-supplied parser result. Use the supplied parser or an equivalent trusted Go AST reader.

Recovery requires exactly one match after removing blank lines. It handles only grouped import declarations whose lines contain ordinary import specifications. Declarations containing comments or multiline literals are excluded. Nonblank text, indentation and line endings must still match; edge blank lines and multiple matches are rejected. Exact searches keep their existing behavior. The regular validator still enforces source inventory, edit bounds and non-overlap.

This repairs edit coordinates, not program semantics. A recovered artifact can still be wrong and must be verified. It does not establish a model-fusion gain or retroactively change an earlier score.
