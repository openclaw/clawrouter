# Critique-assisted graph copying: one development result

A cheap draft, a stronger model's critique, and three cheap repairs produced a graph-copy candidate that passed all 52 original tests and 30 added checks. Its estimated generation cost was **$0.045052**, compared with **$0.054229** for the independent Sol draft. The final candidate passed three converted-view checks that the direct Sol draft failed.

This is one exposed development trajectory. The later checks came from code inspection, and the final repair received new public counterexamples. The result supports this particular repair workflow; it does not establish superiority under matched information, repeated trials, or production workloads.

## Task and initial comparison

The [contract and research note](fusion-graph-copy-study.md) describes the pinned [copystructure v1.2.0 source](https://github.com/mitchellh/copystructure/tree/d4ce1f938f7a7ea2a40bff4544b56be9c00b5e84). The task adds graph-preserving deep copy while retaining APIs, types, source isolation, tags, configured copiers and locking behavior. It is a capability extension, not a claim that upstream documented cycle support.

The original source passed all 52 tests/examples and failed all four public checks and 12 of 14 hidden checks. Independent Luna and Sol drafts both passed those suites. Because Luna passed the public gate, the frozen initial policy skipped all five conditional diagnosis, repair and regeneration steps.

Subsequent inspection found that Luna's root pointer allocation lost a defined pointer type. Three additional checks confirmed that gap. A new critique study then gave Luna and Sol the same cheap candidate, original requirements and original four public tests. Neither critic received the new named-pointer checks or the earlier assessment.

Luna's review consumed its 2,048-token limit without a final verdict. The workflow counted that as a charged failure and did not attempt a repair. Sol returned a critique identifying both the root pointer type loss and lost aliases between converted views of one allocation. Luna revised the code from that critique.

## Expanded verification and correction

The critique-assisted revision passed the named-pointer checks. Five further checks confirmed that it repaired converted map, slice and pointer aliases, but also exposed two regressions: incompatible pointer types sharing an address and distinct empty-slice types could be conflated. One additional Luna repair received those public counterexamples. The final validation also included a withheld check that revisits a pointer after encountering an incompatible reference at the same address.

| Saved candidate | Original tests | Initial graph cases | Named pointers | Typed views/collisions | Revisit | Pointer normalization | Generation estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna draft | 52/52 | 18/18 | 2/3 | 2/5 | — | — | $0.003252 |
| Sol draft | 52/52 | 18/18 | 3/3 | 2/5 | — | — | $0.054229 |
| Sol critique → first Luna repair | 52/52 | 18/18 | 3/3 | 3/5 | — | — | $0.041009 |
| Above → collision repair | 52/52 | 18/18 | 3/3 | 5/5 | 1/1 | 0/3 | $0.043074 |
| Above → normalization repair | 52/52 | 18/18 | 3/3 | 5/5 | 1/1 | 3/3 | $0.045052 |

Independent review then found another legal conversion case: defined pointer types can require an unnamed pointer intermediate. Three checks reproduced the lost aliases, following the [Go conversion rules](https://go.dev/ref/spec#Conversions). A third Luna repair restored those aliases and passed all earlier checks.

The dashes mean unmeasured, not failures. The initial graph column combines four public and fourteen hidden cases. The later columns are post-hoc checks, kept separate from the frozen initial outcomes. Human inspection supplied additional validators; their development cost is outside the generation estimate.

The [initial Luna patch](fusion-graph-copy-cheap.patch), [initial Sol patch](fusion-graph-copy-strong.patch), [first critique-assisted patch](fusion-graph-copy-cross-critique.patch), [collision repair](fusion-graph-copy-pre-normalization.patch), and [final normalized patch](fusion-graph-copy-final.patch) all apply to the same pinned original. Each published patch was reconstructed byte-for-byte against its recorded artifact. Earlier failing candidates remain available in the [manifest](fusion-graph-copy-results.json).

## Cost and limits

The final workflow's five contributing calls were the initial Luna draft, Sol critique, first Luna repair, collision repair and pointer-normalization repair. Its estimated cost is about **17% lower** than the direct Sol draft. Pricing all input tokens at the uncached rate gives **$0.039083** versus **$0.050253**, about **22% lower**. The experiment's seven physical calls, including the independent Sol control and failed Luna review, cost **$0.101555** in total. Shared calls are included in each workflow's cost but charged only once in that experiment total.

These estimates use recorded token usage and pinned tariffs, not verified provider invoices. Native execution, test development and independent code review are excluded. The result has one source, one sample per arm, a post-hoc task expansion and unequal feedback at later stages. No end-to-end latency or population success-rate claim follows from it.

The final lookup scans stored memo entries when resolving aliases. Large-graph performance remains unqualified. Interior-pointer topology and overlapping slice views with different bounds also remain outside the established coverage. Validation used Go 1.27.3; compatibility with older Go versions was not established. No router default or deployment changed.

A [subsequent indexed-memo candidate](fusion-graph-scale.md) retains these correctness checks and measures scaling on a bounded repeated-reference workload. The candidate and timings above remain the original recorded result.

## Reproduce

Apply the final patch to the pinned source and retain its [license](fusion-graph-copy-LICENSE.txt), original tests, `go.mod`, `go.sum` and `reflectwalk` dependency. Generate the public and hidden graph fixtures using [these instructions](fusion-graph-copy-study.md). Add the [named-pointer fixture](fusion-graph-copy-named-pointer_test.go.txt), [typed-view fixture](fusion-graph-copy-typed-views_test.go.txt), [revisit fixture](fusion-graph-copy-revisit_test.go.txt), and [pointer-normalization fixture](fusion-graph-copy-normalization_test.go.txt) as `_test.go` files in the package.

Run `go test -count=1 -v ./...` with Go 1.27.3. The final candidate should pass the original suite, all contract rows with zero mismatches, and the revisit test. The earlier patches should reproduce the failures in the table. Raw model and native receipts remain private; the manifest records their hashes, usage, prices and outcomes.

A [matched-feedback follow-up](fusion-graph-matched-results.md) gives direct Luna and Sol the accumulated public specification. Direct Sol closes the earlier correctness gap; direct Luna still fails four checks. The recorded cost comparison remains limited to this exposed development task.
