# A fresh Axios cheap-first result

On one fresh Axios task, the cheap-first policy matched the independent strong
control's targeted checks at 92.3% lower model cost. Luna passed the visible
checks in one call, so the policy skipped the critic and revision worker. This
is another measured routing result; it does not establish a gain from model
collaboration or justify changing default routing.

The [report](../../benchmarks/fusion/axios-adapter-report.json) retains the fixed
selection, inputs, costs, qualification and artifact hashes. It follows the
[mentor diagnostics](numbered-mentor-smoke-results.md), which added cost without
a useful repair and motivated moving to fresh cases.

## Task and frozen policy

The task is [Axios #5919](https://github.com/axios/axios/pull/5919), addressing
[adapter selection in intercepted Node tests](https://github.com/axios/axios/issues/5844),
at base `bc9af51b1886d1b3529617702f2a21a6c0ed5d92`. The contract covers preferring
available XHR, falling back to HTTP, custom adapters, requested order,
case-insensitive names and clear errors for unavailable or unknown adapters.

The four Axios records were ordered by a fixed hash seed before task bodies or
reference patches were inspected. This was the first record. Neither its task
identity nor base appeared in the audited prior campaign records. The source
archive supplied 223 files, each checked against its pinned Git blob.

Eleven public checks were frozen before reference access. They include a fake
XHR making a complete request in Node, fallback selection and error behavior.
They do not claim to test the full Pretender or browser lifecycle. Three
unmodified original unit files supply 45 preservation tests. The official added
adapter test file supplies five more checks.

The policy allowed one Luna initial attempt. A conclusive compiler,
preservation or public-test failure could trigger one grounded Sol low-effort
critique and one Luna revision. An independent Sol medium-effort control
received the same original source and visible tests. Its result was eligible
as fallback only after the cheap path failed. All selections were sealed before
official-test grading. No official test content entered model prompts or
verification feedback.

## Results

| Path | Model calls | Estimated model cost | Cache-neutral estimate | Public checks | Official + preservation |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cheap / selected policy | 1 | $0.002073 | $0.001873 | 11/11 | 50/50 |
| Strong control | 1 | $0.027044 | $0.023052 | 11/11 | 50/50 |

Both candidates also passed separate syntax checks and all 45 original checks.
The 50-test count includes those 45 originals and five official checks; these
counts must not be added as independent observations. The public checks ran in
a separate process. Independent source review found no P0–P2 defect in either
candidate within the contract.

Two actual model calls cost $0.029117. The selected policy charges only the
cheap call; the control remains in total research spending. The reduction is
92.3% observed and 91.9% cache-neutral. These are client-side usage estimates,
not invoices, and exclude local execution, orchestration and source review.
No latency claim is made. All new usage settled with no unknown charge; the
campaign had $38.667378 remaining.

## Qualification and recovery

The baseline passed syntax and 45/45 original tests, but only 6/11 public and
49/50 official-plus-original checks. The reference passed every selected gate.

The first reference materialization was wrong: running `git apply` from a
nested worktree directory silently skipped the patch paths, leaving baseline
bytes. Its failed 6/11 result is preserved. Applying with an explicit destination
from the repository root changed both intended files, and exact hashes bound
the corrected reference before any model call. No public check was changed to
make the reference pass.

The run reused a cached Linux/arm64 Node 24.22.1 image. A separate dependency
setup pinned the original direct versions and Mocha 10.0.0 with install scripts
disabled. Test containers had no network, read-only source/dependency mounts,
a nonroot user and no capabilities. Temporary workspaces and containers were
retired with matching receipts.

## Reproduction and limits

Use a clean Axios checkout at the base above. Apply either the
[cheap patch](../../benchmarks/fusion/axios-adapters-cheap.patch) or
[strong patch](../../benchmarks/fusion/axios-adapters-strong.patch), then the
[official tests](../../benchmarks/fusion/axios-adapters-official-tests.patch).
The [reference patch](../../benchmarks/fusion/axios-adapters-reference.patch) is
provided separately. Both generated patches reconstruct the captured candidate
bytes exactly.

Install the included [dependency manifest](../../benchmarks/fusion/axios-adapters-deps.package.json)
and [lock](../../benchmarks/fusion/axios-adapters-deps.package-lock.json) in an
isolated directory with scripts disabled, and expose that `node_modules` at the
checkout. Copy the [public fixture](../../benchmarks/fusion/axios-adapters-public.mjs)
as `fusion_public.mjs`, then run:

```sh
node --check lib/adapters/adapters.js
node --check lib/defaults/index.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  test/unit/core/AxiosHeaders.js test/unit/utils/utils.js \
  test/unit/defaults/transformReponse.js test/unit/adapters/adapters.js
```

Axios-derived artifacts retain their [MIT license](axios-LICENSE.txt). Raw model
receipts and native captures remain private; published hashes do not independently
reproduce billing. This is a targeted source/API study, not the full Axios test
suite or a Multi-SWE-bench score. Browser Karma, export builds, declarations and
the remaining repository tests were not qualified. The critic branch was not
exercised; broader savings and capability claims still require more cases.
