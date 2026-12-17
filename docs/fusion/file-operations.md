# Composing edits and new files

`composeFileOperations` combines one worker per path into a complete candidate.
`task.editPaths` identifies existing files; `task.createPaths` identifies files
that are absent in the bound creation contract. Only existing files appear in
`originals` and `expectedDigests`.

Each worker has `id`, `path` and either a rejected `operations: null` or
`operations: {edits, creations}`. Existing-file workers may return anchored
edits for their own path. Creation workers may return a whole-file creation
for their own path. Neither may cross those boundaries.

The existing eight-operation limit is shared across all paths. Per-worker
quotas divide eight slots in task path order, distributing the remainder to
the first paths. The creation admission layer also checks the combined byte
budget. Missing workers or requested creations cannot reach verification.

The verifier receives an object containing the complete `files`, `edits`,
`creations` and `creationContract`. It must return a boolean. The separate
operation lists let an executor distinguish replacing existing content from
creating an absent target; do not discard them and blindly overwrite every
path in `files`.

A passing result retains this complete candidate and lists contributing
workers. An empty new file counts as a contribution, whereas an unchanged
existing file does not. A failed verification returns no accepted files.
Inputs and verifier arguments are snapshotted to prevent caller or verifier
mutation from changing the returned candidate.

This is pure composition. The caller still needs an executor that enforces
the bound absence checks and exclusive creation, and existing edits still
require their normal write checks. The gateway's current edit-only request
schema does not automatically use this API.

For native verification, [materialize the complete candidate](file-workspace.md)
in a task-owned source copy before running its checks.

Use the opt-in [gateway file-repair workflow](gateway-file-repair.md) to produce
these operations with scoped workers and a joint fallback.
