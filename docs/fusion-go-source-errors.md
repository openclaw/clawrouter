# Go source errors at the verifier boundary

An offline verifier may inspect a candidate before compiling it. A malformed import can make the Go parser process exit unsuccessfully. Treating every such exit as an infrastructure failure aborts the workflow instead of rejecting the candidate and allowing the configured fallback.

`identifyGoSourceSyntaxError` and `GoSourceSyntaxError` are exported from `scripts/fusion-go-failure-feedback.mjs`. Call the classifier only in the catch handler around the trusted Go inspector invocation, supplying the exact inspected relative source path.

```js
try {
  return await invokeTrustedGoInspector(path, source);
} catch (error) {
  throw identifyGoSourceSyntaxError(error, path) ?? error;
}
```

The classifier recognizes an `Error` with message `command_failed` and a parser panic whose first line names that exact source path and positive, safe-integer line/column numbers. It rejects unsafe paths, mismatched files and unrelated failures. The typed error retains the source location and first diagnostic, excluding the process stack.

At the candidate-verification boundary, convert only the typed error into a compiler rejection:

```js
if (error instanceof GoSourceSyntaxError) {
  return {valid: false, passed: false, kind: 'compile-failed',
    diagnostics: error.diagnostics,
    sourceSyntax: {path: error.path, line: error.line, column: error.column}};
}
throw error;
```

This is an opt-in adapter API. It does not catch arbitrary provider failures, retry inference, modify candidate code or change Worker defaults. It does not authenticate logs from untrusted processes. The source binding is meaningful only when the caller supplies the trusted inspector and its actual input path.

The motivating malformed-import candidate was reproduced with the native inspector and changed from a thrown parser exception to a compiler rejection. Its already-settled model response was reused. A resumed experiment must separately preserve prior spending and report missing timing measurements honestly; recognizing a syntax error cannot reconstruct a lost timer.

## Source-closure constraints

`GoSourceConstraintError` carries a relative source path and an explicit reason: `external-import`, `cgo-import`, `embedded-files`, `missing-local-package` or `invalid-build-tag`. A verifier can raise it when a candidate violates the declared source closure. These are policy constraints, not claims that the corresponding features are invalid Go. Apply them only when the workload contract actually excludes those features.

`identifyGoBuildConstraintError(error, path)` recognizes the trusted inspector's path-bound `parsing //go:build line` failure. Other command failures remain unclassified. It does not infer a source failure from a timeout, permission error, missing tool or arbitrary panic.

At the candidate boundary, the caller can map a `GoSourceConstraintError` to `valid: false`, `passed: false`, `kind: 'compile-failed'`, with `sourceConstraint: {path, reason}` and its diagnostic. Keep missing root-module metadata and malformed verifier setup as infrastructure failures. A rejection must not authorize a retry of an already completed model request.

The build-tag classifier accepts the exact requested path or its basename, because Go’s `MatchFile` diagnostic uses the basename. The returned error always retains the full requested relative path. A diagnostic naming another directory is not accepted as a suffix match.
