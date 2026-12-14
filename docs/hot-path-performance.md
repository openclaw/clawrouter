# Measuring request performance

See [request flow](architecture.md#data-plane) for cache, selection and
accounting behavior. Compare like scenarios on the same machine, with the same
concurrency, upstream delay and budget mode. Record the revision and runtime.

## Local measurements

Run the [synthetic workerd fixture](../scripts/loadtest-local.mjs) from the
repository root. It intercepts upstream requests and needs no provider key.

```sh
pnpm loadtest:local --concurrency 1 --requests 5 --scenarios messages --budget-mode soft
```

This is a smoke check, not a latency baseline. Increase the request count before
comparing percentiles. Vary one option at a time, such as `--hot-cache off` or
`--budget-mode reserve`. Use `--out` with a path outside the checkout to keep
per-scenario JSON. Inspect failures, time to first byte, total latency, authority
and budget calls, then check usage against upstream requests after drain. Total
RPC counts include background work; they do not prove calls blocked dispatch.

For snapshot queries, the [usage benchmark](../scripts/benchmark-usage-snapshots.mjs)
uses synthetic SQLite events. Set `USAGE_BENCH_SCRATCH` to a volume with room
for the database and `USAGE_BENCH_EVENTS` to control the default million events.
Neither benchmark measures deployed Worker CPU or network latency.

## Deployed targets

Unlike the fixture, [pnpm loadtest](../scripts/loadtest.mjs) sends real requests
and can incur charges. Use only an approved target, concurrency and spend limit.
Supply `--base-url` and `--key-file` (a regular mode-0600 file, at most 4096
bytes), never a key on the command line. Choose `--requests` or `--duration`,
not both. With `--rps`, report dropped opportunities as well as completions.

The [historical investigation](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/hot-path-performance.md)
and [local result files](https://github.com/openclaw/clawrouter/tree/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/performance)
document earlier revisions, not current performance targets.
