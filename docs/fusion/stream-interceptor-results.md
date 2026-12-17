# A verified cheap fast path for stream interceptors

On one small, explicit-API task, the cheap-first policy matched the independent
strong control's test results at about 94% lower model cost. The cheap candidate
passed the public gates, so the policy skipped the critic and repair worker.
This demonstrates an efficient routing decision on this task, not an increase
in multi-model capability or a reason to change default routing.

The [report](../../benchmarks/fusion/stream-interceptor-report.json) follows the
[recovery critic comparison](recovery-critic-results.md), where an unnecessary
critic and worker added cost without changing the candidate.

## Fixed task and policy

The third and final record in the previously frozen unused Go-zero order was
[Go-zero #1907](https://github.com/zeromicro/go-zero/pull/1907), addressing
[custom stream interceptors](https://github.com/zeromicro/go-zero/issues/1887).
Its title names `WithStreamClientInterceptor`; the contract fixed that API
before reference access. The source base is
`95282edb78f9ea1f70ce210de8b4fc58c636c458`.

The five public checks were written and reviewed before reference access.
They use real bidirectional gRPC streams over `bufconn` to check invocation,
option order, unary isolation, rejection propagation, both client constructors
and isolation between clients. Original tests remain intact.

The revised policy was fixed before model calls:

- Give Luna at most two attempts, using the production compiler, existing tests
  and the five public checks as feedback.
- If those gates pass, keep that candidate and skip the critic and worker.
- Otherwise, allow one Sol low-effort critique with a hard 32 KiB context limit.
  Request a Luna correction only for nonempty findings; at most two corrections.
- Run an independent Sol medium-effort control with the same original inputs
  and at most two attempts. Reuse it as fallback only after public failure.
- Seal all selections before withheld grading. Do not switch after seeing it.

The critic/fallback branches were not exercised in this run.

## Measured result

| Path | Calls on path | Estimated model cost | Cache-neutral estimate | Withheld tests |
| --- | ---: | ---: | ---: | ---: |
| Cheap / selected policy | 1 | $0.001881 | $0.001574 | 153/153 |
| Strong control | 1 | $0.032864 | $0.026718 | 153/153 |

Both candidates also passed the separate compiler, 152 original tests and five
public streaming checks. These counts overlap: the withheld suite includes
existing tests. Independent source review found no P0–P2 issue in either
implementation. Both add an alias and use the existing stream-chain helper,
preserving default interceptors and option ordering.

Two actual model calls cost $0.034745 in total. The selected policy uses only
the cheap call; the comparison's strong call remains in research spending.
The policy reduction is about 94.3% observed and 94.1% cache-neutral. Estimates
come from provider usage, not invoices, and exclude source review, local
execution and orchestration. No service-latency claim is made. The campaign
had $38.698105 remaining afterward, with earlier spending and holds preserved.

## Qualification and isolation

One 583,424-byte source archive supplied 987 files, all checked against pinned
Git blobs. The existing Go 1.21.13 toolchain, Linux/arm64 image and module cache
were reused; only missing dependency versions were fetched. No new model,
GPU or VM was allocated.

An unchanged original test expects a non-loopback interface. It initially failed
in a loopback-only container. A suspected RPC timeout was not the actual failure;
the proposed test rewrite was discarded. Qualification instead creates a dummy
IPv4 interface inside the isolated container, without an external route, then
drops UID/GID and all capability sets before Go runs. The bootstrap smoke check
verified the interface, lack of a default route and dropped capabilities. Source,
modules and the helper stay read-only; only build and temporary paths are writable.

Reference inspection found an incidental server comment edit and synchronized
reads in logging tests. All affected test packages—`zrpc`, `zrpc/internal` and
`core/logx`—are included. The reference passed all 153 tests; the baseline failed
feature-test compilation. No original assertions were removed or rewritten.
Package-qualified identities prevent unrelated tests with the same name from
being combined.

The output directory is reserved before billing, and a test confirmed an
existing directory is rejected before credentials or dispatch. This avoids the
filename collision that interrupted the preceding study.

## Reproduction and limits

Use a clean checkout of the pinned Go-zero base. Apply either the
[cheap patch](../../benchmarks/fusion/stream-interceptor-cheap.patch) or
[strong patch](../../benchmarks/fusion/stream-interceptor-strong.patch). The
[reference patch](../../benchmarks/fusion/stream-interceptor-reference.patch)
is provided separately. Copy the
[public fixture](../../benchmarks/fusion/stream-interceptor-public_test.go.fixture)
into `zrpc/fusion_public_test.go`, and apply the
[official test patch](../../benchmarks/fusion/stream-interceptor-official-tests.patch).

```sh
go build ./zrpc/...
go test -json -vet=off -count=1 ./zrpc ./zrpc/internal ./core/logx
```

The combined reproduction above passed 158/158 tests with the cheap candidate.
That count includes the official suite plus the five public checks.

The original interface-dependent test needs a non-loopback IPv4 interface.
The [fixture helper](../../benchmarks/fusion/stream-interceptor-interface.go.fixture)
was used only inside the isolated test container before dropping capabilities.
The study did not run `go vet`. Go-zero-derived artifacts retain the
[Go-zero license](gozero-LICENSE.txt).

This is a targeted package study, not a full-repository Multi-SWE-bench score.
It does not prove that the conditional critic helps on hard tasks, that the
cheap model is generally interchangeable with the strong model, or that the
policy improves latency. Raw provider receipts and complete native captures
remain private; published patches and hashes do not independently reproduce
live billing. Default routing remains unchanged.
