# Native candidate workspaces

`createFileOperationWorkspace` materializes the complete candidate supplied by
`composeFileOperations` into a fresh, private directory. It accepts an immutable
source tree, a separate existing parent directory for candidates, the source
revision and inventory, task scopes, and the candidate's files, anchored edits,
creations and creation contract.

```js
const workspace = createFileOperationWorkspace({
  parentDir, sourceRoot, sourceRevision, inventory, task, candidate,
});
try {
  // The verifier reads workspace.path.
} finally {
  const cleanup = workspace.close();
  // The owner handles cleanup.retained when cleanup.complete is false.
}
```

Use `readFileOperationInventory(sourceRoot)` to obtain the typed file and directory
inventory before creating the absence contract. Both roots must be absolute,
physical directories. Keep the source immutable during materialization and hold
exclusive ownership of the candidate parent. The factory rejects symlinks and
special files, checks source hashes and identities again after copying, and
requires every creation's directory ancestors to exist. It preserves regular
file bytes and permission bits; source metadata such as timestamps, ACLs and
extended attributes is not cloned. Editable text must be lossless UTF-8.

New files use exclusive creation, with no empty placeholders. Existing edits are
applied to the private copy against their original anchors. The factory checks
that the complete resulting inventory matches the candidate before returning.
The receipt identifies the source revision, creation contract, materialized
inventory digest, and edited/created paths. This is preparation for verification,
not a passing test result or a sandbox for executing candidate code.

Call `close()` after the verifier has stopped using the directory. Cleanup removes
only entries with the recorded identity, mode and bytes. Added, replaced or
modified entries are retained and reported; a substituted root is never traversed.
Repeated calls return the first cleanup result, so retained material requires an
explicit decision by its owner. A materialization failure throws
`FILE_OPERATION_MATERIALIZATION_FAILED` with a sanitized reason and a `cleanup`
receipt including the candidate path. Validation failures before allocation throw
without a workspace. Source files are never rewritten.

This API requires cooperative, exclusive filesystem ownership. It detects common
source changes and uncertain cleanup outcomes; it does not provide protection
against hostile concurrent filesystem mutation, process crashes or storage loss.
It does not change gateway request schemas or enable file creation by default.
