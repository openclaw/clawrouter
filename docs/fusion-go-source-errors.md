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
