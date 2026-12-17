# Read-only discovery context

`createDiscoveryRepairPlan` sends full read-only files by default. For large
files, opt into the line ranges already chosen by source discovery:

```js
const plan = createDiscoveryRepairPlan({
  selection, files, sourceRevision, readOnlyPaths, workerModel,
  readOnlyContext: 'selected-windows',
});
```

Each excerpt identifies its original line range and labels every line with its
absolute source number. The handoff retains complete editable files, including
for fallback requests. Its binding includes the original source manifest and a
hash of the rendered read-only context. Execution and verification still use
the original full snapshot.

`maxSourceBytes` counts full editable sources plus the rendered context,
including labels. Transport limits separately include JSON and prompt overhead.
A source budget alone does not guarantee a request fits the transport limit.

This addresses a mapping-task preflight that exceeded the 128 KiB request limit
when full read-only files were included. Using its selected windows produced
17,565-byte worker and 39,861-byte fallback requests. The option remains opt-in;
these sizes are evidence from that task, not a general compression guarantee.
