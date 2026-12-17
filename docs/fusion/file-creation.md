# Explicit file-creation admission

`createFileCreationContract` records which absent paths a caller permits a
Fusion task to create. It binds the source revision, complete source inventory
and sorted path list with a deterministic hash. An existing empty file is an
existing file, not an absent path.

```js
const contract = createFileCreationContract({
  sourceRevision,
  inventory,
  createPaths: ['scripts/helper.mjs'],
});

const admitted = admitFileCreations({
  contract,
  sourceRevision,
  inventory,
  creations: [{path: 'scripts/helper.mjs', content: helperSource}],
  edits: admittedExistingEdits,
  maxOperations: 8,
});
```

The inventory contains every source entry and its directory ancestors. Entries
have `path` and `kind` (`file`, `directory` or `symlink`). Files carry their
content `sha256`; symlinks carry the hash of their link-target bytes. Directories
carry no content hash. Revision identities are lowercase 40- or 64-digit hashes.
Callers must obtain this inventory from their trusted source snapshot.

This first contract requires every parent directory to exist in the inventory.
It does not authorize directory creation or following symlinks. Existing
targets, non-directory ancestors, duplicate declarations and overlapping file
paths are rejected. A new file may contain an empty string. Text must encode
losslessly as UTF-8 and is retained without newline normalization.

Admission rechecks the contract against the supplied revision and inventory.
Each creation counts as one operation and is limited to 16,000 UTF-8 bytes.
Creations and existing edits together must fit the selected operation limit
(at most eight) and a 48,000-byte serialized `{edits, creations}` payload. The
existing edits must already have passed their own scope, anchor and overlap
validation; this helper counts them but does not replace that validation.
Composition must use that same immutable edit snapshot after admission.

Returned contracts and admitted creation objects are detached from caller
input and frozen. Partial worker admission may contain no creation; complete
composition must separately require every requested file and verify the whole
result.

This module performs no filesystem access. A self-consistent hash is not
authenticated provenance and cannot establish that a live filesystem target
is absent. The caller must preserve the trusted creation scope, and the native
materializer must independently check absence and create exclusively. Native
materialization and gateway composition are separate integration steps;
existing edit-only paths do not automatically enable creation.

[Mixed operation composition](file-operations.md) preserves the separate
existing-edit and absent-file creation scopes through complete verification.
