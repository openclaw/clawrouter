# Drop-cursor repair: verified recovery without a fusion advantage

The retained repair passes 11 public behavior checks, 13 original package tests,
and independent source review. Its final direct Luna call cost $0.002139. The
matched Mistral Small call cost $0.004221 and failed source-anchor admission.
This case supports direct repair of the saved candidate, not a quality or cost
advantage from mixing models.

This is retrospective development on
[gRPC issue 2623](https://github.com/grpc/grpc-go/issues/2623), using
`grpc/grpc-go` at `914c52b240b05e4562b1d09e5e7cf3c57495d442`. Tests and repair
protocols evolved after inspecting earlier failures. It is not a fresh benchmark
score. The original guided joint/scoped comparison had no qualified policy and
remains a failure: four calls, $0.008111.

## What the extra checks caught

The task preserves the drop position across connectivity changes and resets it
when a changed server list arrives. Seven initial probes covered serial READY,
no-ready, TransientFailure, equal-list, changed-list, and shorter-list behavior.

A Luna review/revision passed those seven probes and all 13 original tests.
Source review found that snapshotting an old picker's cursor loses advances when
a request retains that picker and calls it after replacement. Three additional
probes exercise overlapping picker generations and isolation between changed
server lists. The earlier repair passes only eight of these ten probes.

A subsequent Luna review/revision passed all ten probes and 13 original tests.
Source review found a different regression: sharing a picker while shortening
its ready-backend slice leaves the backend index out of range. The eleventh
probe performs a backend pick before shrinking that slice and reproduces the
panic. The earlier ten-check pass remains reported; it does not qualify this
artifact.

The final direct repair normalizes that backend index under the picker mutex.
It passes all 24 checks and source review. The probes cover specific deterministic
interleavings; they do not prove every possible in-flight stale-picker ordering.

## Recorded comparisons

Costs below include each row's new calls, excluding the shared earlier candidate.

| Stage | Route | New calls | Cost | Public / original tests | Qualification |
| --- | --- | ---: | ---: | --- | --- |
| Serial repair | Luna review → Luna revision | 2 | $0.003057 | 7/7; 13/13 | Rejected later for overlapping cursors |
| Serial repair | Mistral Small review → Luna revision | 1 | $0.002121 | No revision dispatched | Review grounding failed |
| Overlap repair | Luna review → Luna revision | 2 | $0.004612 | 10/10; 13/13 | Rejected later for shrinking-backend panic |
| Overlap repair | Luna review → Mistral Small revision | 2 | $0.003113 | 0/10; 11/13 | Failed |
| Panic repair | Direct Luna | 1 | $0.002139 | 11/11; 13/13 | Retained after source review |
| Panic repair | Direct Mistral Small | 1 | $0.004221 | Not executed | Source-anchor admission failed |

The overlap routes start from the same candidate and use separately sampled
Luna reviews. They compare complete routes, not the isolated effect of the
writer model. Both use 2,048 review tokens and 4,096 revision tokens as ceilings.
The direct repairs receive the same saved candidate, public tests and panic
feedback, with a 6,144-token ceiling each and no critic, retry or fallback.

Models are `openai/gpt-6-luna` at low reasoning effort and
`mistral/mistral-small-2603` without a reasoning-effort field. They use their
provider-compatible output-token fields. Smaller does not imply cheaper: in the
final comparison, the rejected Mistral call cost nearly twice as much.

All case development, including earlier failed drafts and repairs, cost
$0.053786 over 22 calls. The complete selected path cost $0.017553; $0.002139 is
only its final repair. Costs are gateway client estimates from usage metadata,
not provider invoices. Local verification and development time are excluded.
No default routing policy is promoted by this result.

## Reproducing the functional result

The [report](../../benchmarks/fusion/grpc-drop-cursor-study.json) records costs,
admission outcomes and artifact hashes. The
[qualified patch](../../benchmarks/fusion/grpc-drop-cursor-qualified.patch) and
[11-test probe](../../benchmarks/fusion/grpc-drop-cursor-public_test.go.fixture)
reproduce the retained behavior. The
[predecessor patch](../../benchmarks/fusion/grpc-drop-cursor-shrink-regression.patch)
passes ten public checks but panics in the shrinking-backend check. Apply each
patch to a separate clean checkout of the pinned base; do not stack them.

With the qualified patch applied, copy the probe to
`balancer/grpclb/fusion_drop_index_test.go`. Using Go 1.23.5 and a populated module
cache, run from that gRPC checkout:

```sh
CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off \
  go test -json -count=1 -vet=off -timeout=120s \
  -run '^TestFusionDropIndex' ./balancer/grpclb
CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off \
  go test -json -count=1 -vet=off -timeout=120s \
  -skip '^TestFusionDropIndex' ./balancer/grpclb
```

Expect 11 passing public test identities and 13 passing original identities.
The recorded runs used Linux ARM64, two CPUs, 2 GiB, an existing module cache,
and no network. The checked-in artifacts reproduce functional checks; model
request/response and billing receipts are not included in this public report.

A later [fresh original-source comparison](drop-cursor-fresh-comparison.md)
includes independent joint and sequential baselines; the small solo model wins.
