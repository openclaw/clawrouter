# ClawRouter documentation

Start with the guide for the task. For behavior that varies by version, use the
source and tests at the revision you run. A merged change need not be deployed.

## Use the gateway

- [OpenClaw setup](openclaw.md) and [Codex setup](codex.md)
- [API and request formats](api-reference.md)
- [Usage, costs and activity](personal-usage-reporting.md) and [spending limits](agent-spend-control.md)
- [Content retention](content-retention.md) and [Fusion routing](fusion-router.md)

## Run or extend it

- [Self-hosting](self-hosting.md), [Cloudflare deployment](deploy-cloudflare.md) and [isolated staging](fakeco.md)
- [Upgrade and recovery](deployment-compatibility.md) and [source releases](../RELEASING.md)
- [Architecture](architecture.md), [provider plugins](provider-plugins.md) and [local performance checks](hot-path-performance.md)

## Benchmarks

[Workload qualification](fusion-workloads.md), [benchmark procedures](fusion-benchmark.md)
and [evaluation](fusion-evaluation.md) describe experiments. They do not select
production routes or establish a quality or cost advantage for a current model.
The [six-source shared-draft comparison](fusion-broad-paired.md) separates cheap
draft success from actual repair gains.
The [four-task native CLI comparison](fusion/native-prospective-results.md) records
no edit-union gain and separates operational failures from development recoveries.

## Historical evidence

The [pre-cleanup tree](https://github.com/openclaw/clawrouter/tree/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs)
retains the studies, raw measurements, retired handoffs and UI captures with their
original code and tests. Use it to investigate a historical result, not as a runbook.
For example, from a checkout with that commit:

```sh
git show f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6:docs/fusion-small-models.md
```

Keep new run output outside the documentation tree. Record the revision, fixture,
method, limitations and a durable evidence link when a result informs a decision.
