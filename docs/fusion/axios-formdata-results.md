# FormData exposes a cheap-first verification gap

On the fourth fixed Axios case, the cheap candidate passed every visible check
but failed an official test. The strong control passed all selected tests.
The failure-only critic policy chose cheap and missed the defect. That policy
is not ready for default promotion.

## Original fixed-order comparison

The task is [Axios #5661](https://github.com/axios/axios/pull/5661), addressing
[unnecessary stringification of binary uploads](https://github.com/axios/axios/issues/5659),
at base `0abc70564746496eb211bbd951041b4655aec268`. Fourteen public checks were
frozen before reference access. Tiny buffers with throwing `toString()` methods
expose the conversion path without allocating a 512 MB upload. Native, Node,
tagged and legacy FormData remain positive cases. A custom-adapter request
checks Axios transformation without network traffic.

| Path | Calls | Cost estimate | Cache-neutral | Original | Public | Official + original |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cheap / selected policy | 1 | $0.001962 | $0.001658 | 41/41 | 14/14 | 43/44 |
| Strong control | 1 | $0.033456 | $0.027370 | 41/41 | 14/14 | 44/44 |

Both passed syntax. The 44-test count includes 41 originals and three official
additions; those counts are not independent observations. Selections were sealed
before official grading. No official tests or reference code entered model inputs.
The reference passed all gates; the baseline passed 6/14 public and 42/44 combined
checks.

The cheap change adds an `append` check around the old predicate. It still calls
`toString()` on a Buffer that has an append method, which the official suite
rejects. Independent source review found a second edge case: the same outer
check rejects a genuine native FormData instance whose append member is not
callable. The contract required append capability for duck typing, while
preserving native-instance recognition. Source review found no P0–P2 issue in
the strong candidate within scope.

The original trial made two calls costing $0.035418, all settled. The critic and
revision did not run because cheap passed visible verification. Lower cost is
not a quality-matched saving here. The [report](../../benchmarks/fusion/axios-formdata-report.json)
retains this failure unchanged.

## Frozen four-case cohort

| Fixed case | Cheap policy | Strong control | Disposition |
| --- | --- | --- | --- |
| [Adapters #5919](axios-adapter-results.md) | pass | pass | evaluated |
| [Headers #5085](axios-cookie-results.md) | pass | pass | evaluated |
| [Serializers #5338](axios-serializer-qualification.md) | — | — | excluded before inference: incompatible frozen API contract |
| FormData #5661 | fail | pass | evaluated |

Three cases were evaluated and one excluded. Cheap and the failure-only critic
policy accepted two of three; strong accepted three of three. All three cheap
candidates passed visible verification, so the conditional critic was never
exercised. Six comparison calls cost $0.086020. This is a small, targeted study
of public historical Axios code, with no training-contamination guarantee,
full-repository score, latency claim or default promotion.

## Separate blind-critic diagnostic

After observing the failure, a separately budgeted diagnostic sent the same
cheap candidate and unchanged task to the existing grounded critic. It did not
send official tests, reference code, hidden results, the human source finding
or the strong candidate. This is post-outcome diagnosis, not a fresh trial or a
replacement for the failed policy result.

The critic independently identified the native-instance issue. Its grounded
finding triggered one cheap-model revision. A separate post-outcome probe
confirmed the specific repair:

| Candidate | Native FormData with shadowed append | Official + original |
| --- | ---: | ---: |
| Original cheap | fail | 43/44 |
| Critic-guided revision | pass | 43/44 |
| Strong control | pass | 44/44 |

The revised candidate still stringifies a binary value that exposes an append
function. Independent source review confirmed the remaining P2 defect. The
critic repaired one behavior, but did not produce an acceptable solution to the
whole task.

The critic cost $0.004046 and the revision $0.001220, for $0.005266 incremental
cost. Including the original cheap call, that path cost $0.007228 and still
failed acceptance. Total research spending for this case was $0.040684; the
three-case comparison plus diagnostic cost $0.091286. All new charges settled,
with $38.605209 left in the campaign budget.

The [diagnostic report](../../benchmarks/fusion/axios-formdata-critic-diagnostic.json)
contains costs, boundaries and hashes. The
[critic finding](../../benchmarks/fusion/axios-formdata-critic-findings.json),
[revised patch](../../benchmarks/fusion/axios-formdata-revised.patch) and
[post-outcome native probe](../../benchmarks/fusion/axios-formdata-native-edge.mjs)
make the limited improvement reproducible. Run the native probe with
`FUSION_SOURCE_ROOT` pointing to each patched checkout. It was authored after
diagnosis and was not supplied to the model or counted as a held-out success.
All 23 native containers and temporary test workspaces from the original trial,
diagnostic and edge probe were retired.

## Reproduce

Use the pinned Axios base. Apply the
[cheap](../../benchmarks/fusion/axios-formdata-cheap.patch) or
[strong](../../benchmarks/fusion/axios-formdata-strong.patch) patch. The
[reference](../../benchmarks/fusion/axios-formdata-reference.patch) is separate.
Expose the existing [dependency manifest](../../benchmarks/fusion/axios-adapters-deps.package.json)
and [lock](../../benchmarks/fusion/axios-adapters-deps.package-lock.json) from an
isolated installation with scripts disabled. The four roots and 95 dependency
edges match this source's locked identities; all 732 installed entries were
verified. No new dependency installation was needed.

Copy the [public fixture](../../benchmarks/fusion/axios-formdata-public.mjs) to
`fusion_public.mjs` and run:

```sh
node --check lib/utils.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  test/unit/core/AxiosHeaders.js test/unit/utils/utils.js \
  test/unit/defaults/transformReponse.js
```

Then apply the [official test patch](../../benchmarks/fusion/axios-formdata-official-tests.patch)
and rerun the Mocha command for the combined 44-test roster. These native tests
used Linux/arm64 Node 24.22.1, read-only source and dependencies, no network,
nonroot execution and no capabilities. Large-file performance, browser behavior
and the rest of Axios remain unqualified. Costs are client-side usage estimates,
not invoices, and exclude local compute, orchestration and independent reviews.
Raw captures remain private. Axios-derived artifacts retain the
[MIT license](axios-LICENSE.txt).
