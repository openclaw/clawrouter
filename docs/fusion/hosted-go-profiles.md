# Hosted Go profiles

The manual `fusion-hosted-go.yml` workflow has two explicit profiles:

| Profile | Task | Public behavior |
| --- | --- | --- |
| `trace` (default) | GoZero 2363 | Register exact span names to omit from tracing. |
| `mapping` | GoZero 1969 | Accept allowed integer options and reject disallowed values. |

Select the profile together with an optional sealed candidate manifest. A
manifest for the wrong task or base is rejected before runtime preparation.
The mapping input is `benchmarks/fusion/candidates/gozero-options-v695.json`.

For the equivalent command-line invocation:

```sh
FUSION_GO_PROFILE=mapping node scripts/fusion-hosted-go-candidates.mjs \
  ./qualification-output benchmarks/fusion/candidates/gozero-options-v695.json
```

Each run prepares one original-only dependency/build seed, executes both full
source qualification rounds, and checks the public negative/reference and
accept-all/reject-all controls before grading the sealed candidates. Candidate
original and canonical phases run the full repository suite. The public phase
runs its explicitly named package and test pattern. No model calls occur here.
Unknown profiles are rejected; the default trace profile remains available.

Mapping's public probe tests 0, 1 and 2 across ten signed/unsigned integer types.
It also checks that successful decoding preserves the value. Its test-only
control function lets accept-all and reject-all implementations demonstrate
that the probe discriminates both sides of the requirement. Candidate source,
profile, runtime and cleanup are bound by the same receipts as the trace profile.

The included pair was sealed after local package/public checks. Both candidates
passed full-repository original and canonical grading in
[run 49954222112](https://github.com/openclaw/clawrouter/actions/runs/49954222112).
The [development report](mapping-development-results.md) separates that evidence
from package-only follow-ups and cost estimates.

The canonical mapping patch adds a test to a file that also contains audited
random-name test groups. Canonical phases therefore use a separately pinned
source hash and entropy contract. Original and public phases retain the
original source contract; neither identity check is disabled.

The mapping task comes from the public
[GoZero integer-options issue](https://github.com/zeromicro/go-zero/issues/1958)
and its pinned Multi-SWE-bench row. Candidate source follows the
[upstream MIT license](gozero-LICENSE.txt).

Mapping uses [the upstream snapshot's release toolchain](https://github.com/zeromicro/go-zero/blob/af05219b70c5e18542ebb499b18a1dff6ffacc6d/.github/workflows/release.yaml), Go 1.17.5. Its original
GET/HEAD nil-body tests fail under Go 1.21.13 because of a changed standard-library
multipart check. The first Go 1.21.13 run is retained as failed qualification;
no fixture or test assertion was edited to hide it. Trace retains Go 1.21.13.

Go 1.17.5 emits test JSON without package-start events. Its version-specific
adapter inserts only that framing before each package's first real event.
Raw output hashes and all test/terminal events are retained. The strict parser
still rejects incomplete or duplicate terminal streams, and modern Go output
bypasses this adapter. The adapter source is pinned in the runtime profile.
