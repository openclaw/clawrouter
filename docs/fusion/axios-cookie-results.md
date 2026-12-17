# A second fresh Axios cheap-first result

On the second fixed-order Axios task, the cheap-first policy matched the strong
control on every targeted check at 93.7% lower estimated model cost. Luna passed
in one call, so neither the critic nor revision worker ran. This supports the
cheap-first routing path; it does not demonstrate a collaboration gain or
justify changing default routing.

The [report](../../benchmarks/fusion/axios-cookie-report.json) records the
selection, qualification, costs and artifact hashes. The
[first Axios result](axios-adapter-results.md) covers the preceding fixed case.

## Task and qualification

[Axios #5085](https://github.com/axios/axios/pull/5085) fixes header arrays,
including [Set-Cookie in response interceptors](https://github.com/axios/axios/issues/5028).
The source base is `85740c3e7a1fa48346dfcbd4497f463ccb1c1b05`.
This was the second of four records ordered before task bodies or reference
patches were inspected. All 178 source files were checked against pinned Git blobs.

The runtime contract covers construction, setting, parsing, normalization and
JSON export without flattening arrays or splitting embedded commas. Thirteen
public checks were frozen before reference access, including real loopback HTTP
requests with one or multiple Set-Cookie values and response interceptors.
Thirty-one unmodified original tests check scalar behavior and related utilities.
The official patch adds two checks, run alongside those 31 originals. The
existing unrelated test requiring an external service is excluded by an exact
suite filter.

The baseline passed syntax and all originals but only 4/13 public and 31/33
official-plus-original tests. The runtime reference passed every selected check.
The reference declaration change in `index.d.ts` was excluded: this trial edits
and qualifies only `lib/core/AxiosHeaders.js`.

A harness defect surfaced during qualification: Mocha returned `2` for two
failures, while the parser expected `1` for every failing run. The failed parsing
attempt was retained. After correcting the exit-count check, a baseline-only
rerun reproduced both expected failures. The successful reference runs and
public contract were unchanged; all inputs were then frozen before model calls.

## Results

| Path | Calls | Estimated model cost | Cache-neutral estimate | Public | Official + original |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cheap / selected policy | 1 | $0.001269 | $0.001102 | 13/13 | 33/33 |
| Strong control | 1 | $0.020216 | $0.016874 | 13/13 | 33/33 |

Both also passed syntax and a separate run of all 31 original tests. The 33-test
count includes those originals; do not add them as independent observations.
The selected candidates were sealed before official-test grading. Neither the
reference nor official tests entered model prompts or verification feedback.

The frozen policy allowed one Luna medium-effort attempt, a conditional grounded
Sol low-effort critic and one Luna revision after a conclusive visible failure,
and an independent Sol medium-effort control from the original input. The
critic branch was not needed. Independent source review found no P0–P2 issue in either candidate within the
runtime contract. It supplements these targeted tests;
browser behavior, declarations and the full Axios suite remain unqualified.

Two actual calls cost $0.021485. Observed savings are 93.7%; cache-neutral savings
are 93.5%. Costs are client-side usage estimates, not invoices, and exclude local
execution, orchestration and source review. All new calls settled; campaign
remaining budget was $38.645893. No latency claim is made.

Across the first two fixed cases, the cheap paths cost $0.003342 versus $0.047260
for the controls, with both passing their targeted checks. Two tasks from one
repository are insufficient evidence for general routing savings. The remaining
fixed cases must retain failures and costs too.

## Reproduce

Start with a clean Axios checkout at the pinned base. Apply either the
[cheap](../../benchmarks/fusion/axios-cookies-cheap.patch) or
[strong](../../benchmarks/fusion/axios-cookies-strong.patch) patch. A runtime-only
[reference patch](../../benchmarks/fusion/axios-cookies-reference.patch) is
provided separately.

Reuse the preceding case's [dependency manifest](../../benchmarks/fusion/axios-adapters-deps.package.json)
and [lock](../../benchmarks/fusion/axios-adapters-deps.package-lock.json) in a separate
installation with scripts disabled. The four root versions and 95 canonical
dependency edges match this source's locked identities; differing hoisting is
accounted for. All 732 cached dependency entries were verified. No dependency
installation or download was repeated for this case.

Expose that `node_modules` to the checkout. Copy the
[public fixture](../../benchmarks/fusion/axios-cookies-public.mjs) to
`fusion_public.mjs`. Before applying official tests, run:

```sh
node --check lib/core/AxiosHeaders.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  test/unit/core/AxiosHeaders.js test/unit/utils/utils.js \
  test/unit/defaults/transformReponse.js
```

Then apply the [official tests](../../benchmarks/fusion/axios-cookies-official-tests.patch)
and run the combined roster once:

```sh
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  test/unit/core/AxiosHeaders.js test/unit/utils/utils.js \
  test/unit/defaults/transformReponse.js test/unit/regression/bugs.js \
  --grep '^(AxiosHeaders |utils |transformResponse |issues 5028 )'
```

Qualification used cached Linux/arm64 Node 24.22.1, no network, read-only source
and dependency mounts, a nonroot user and no capabilities. All 17 owned test
containers and workspaces were retired. Raw model/native receipts remain private;
published hashes do not independently reproduce billing. Axios-derived artifacts
retain the existing [MIT license](axios-LICENSE.txt). This is a targeted runtime
study, not a full repository qualification or a Multi-SWE-bench score.
