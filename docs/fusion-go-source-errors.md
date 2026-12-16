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

## Native compiler locations

A verifier using cached module dependencies may compile directly instead of invoking the source inspector. Its failed build can then contain a normal Go diagnostic without `sourceSyntax` metadata. `identifyGoCompilerSyntaxError({diagnostics, files, editPaths})`, also exported from `scripts/fusion-go-failure-feedback.mjs`, extracts a typed location for this case.

Call it only after a trusted compiler has failed and the verifier has bound the compiled files to its candidate snapshot. Supply those exact candidate files and the permitted production edit paths. The helper accepts only explicit `syntax error:` diagnostics naming one editable file, with line and UTF-8 byte column inside that source. An optional `./` prefix is normalized. Multiple syntax errors must name the same file. Unrelated output, non-syntax errors, absolute paths, test files, missing files and out-of-range locations return `null`.

```js
const syntax = identifyGoCompilerSyntaxError({
  diagnostics: failedBuild.diagnostics,
  files: compiledCandidateFiles,
  editPaths: task.editPaths,
});
if (syntax) {
  failedBuild.sourceSyntax = {path: syntax.path, line: syntax.line, column: syntax.column};
}
```

This only supplies a source-bound location. It does not authenticate compiler output, modify code, accept the candidate or authorize inference by itself. The caller still owns provenance, failure classification, repair budgets and complete re-verification.

A retained cached-module compilation failure exercised this path: the candidate bytes matched the verifier's recorded source hash, and the classifier recovered the reported line 254, column 2 in the editable file without changing the source. This replay used no new model calls or native executions. It verifies classification, not repair success or performance.

## Source-closure constraints

`GoSourceConstraintError` carries a relative source path and an explicit reason: `external-import`, `cgo-import`, `embedded-files`, `missing-local-package` or `invalid-build-tag`. A verifier can raise it when a candidate violates the declared source closure. These are policy constraints, not claims that the corresponding features are invalid Go. Apply them only when the workload contract actually excludes those features.

`identifyGoBuildConstraintError(error, path)` recognizes the trusted inspector's path-bound `parsing //go:build line` failure. Other command failures remain unclassified. It does not infer a source failure from a timeout, permission error, missing tool or arbitrary panic.

At the candidate boundary, the caller can map a `GoSourceConstraintError` to `valid: false`, `passed: false`, `kind: 'compile-failed'`, with `sourceConstraint: {path, reason}` and its diagnostic. Keep missing root-module metadata and malformed verifier setup as infrastructure failures. A rejection must not authorize a retry of an already completed model request.

The build-tag classifier accepts the exact requested path or its basename, because Go’s `MatchFile` diagnostic uses the basename. The returned error always retains the full requested relative path. A diagnostic naming another directory is not accepted as a suffix match.
