# Axios serializer case: excluded before inference

The third fixed Axios case, [#5338](https://github.com/axios/axios/pull/5338), was
excluded before model calls. The reference changes the existing serializer APIs,
so it cannot qualify the frozen compatibility contract. Cost: **$0**, with no
new dependency installation. Remaining campaign budget: **$38.645893**.

This case stays in the [fixed sequence](../../benchmarks/fusion/axios-adapter-report.json).
It is not a model failure, success or cost-saving result. The first two cases
passed their targeted comparisons; this third case supplies no model outcome.

## What failed qualification

Before reference access, the runtime subset required null query parameters to
become bare keys while preserving existing helper calls, visitor receivers,
form targets, array options and binary handling. It explicitly excluded the
proposed class architecture and TypeScript changes. Independent fixture review
found that contract consistent with the existing interfaces and stated runtime
fixes; the reference then revealed the interface mismatch.

| Gate | Original baseline | Full reference patch |
| --- | ---: | ---: |
| Syntax | pass | pass |
| Original preservation tests | 41/41 | 41/41 |
| Frozen public checks | 11/16 | 7/16 |

For example, the reference changes `toFormData(obj, target, options)` to
`toFormData(obj, options)` with the target supplied through `this`. Its
`AxiosURLSearchParams` constructor accepts serialized pairs rather than the
previous object input. Visitor receivers, default array serialization and form
handling also change. Those differences make the frozen compatibility tests
unsuitable as acceptance tests for this new API. A failing reference here does
not establish that the intended new API is defective.

The [machine report](../../benchmarks/fusion/axios-serializer-qualification.json)
retains all failing test names and input hashes. No public assertion was changed
after reference access to turn this into a passing case. No candidate, critic,
revision or strong-control call was made. A future evaluation of the class API
needs a separately frozen task and suitable held-out tests.

## Reproduce the boundary

Use Axios base `7fbfbbeff69904cd64e8ac62da8969a1e633ee23`. Expose the previously
qualified [dependency installation](../../benchmarks/fusion/axios-adapters-deps.package-lock.json)
using its [manifest](../../benchmarks/fusion/axios-adapters-deps.package.json).
Copy the [public fixture](../../benchmarks/fusion/axios-serializers-public.mjs)
to `fusion_public.mjs` and run:

```sh
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  test/unit/core/AxiosHeaders.js test/unit/utils/utils.js \
  test/unit/defaults/transformReponse.js
```

Apply the complete [reference patch](../../benchmarks/fusion/axios-serializers-reference.patch)
and repeat. The reference's manifest change is for a separate official test;
these selected checks use the qualified dependency set without another install.
The native runs used cached Linux/arm64 Node 24.22.1, read-only source/dependency
mounts, no network, a nonroot user and no capabilities. All six test containers
and workspaces were retired. Original and reference source hashes are retained.
Axios-derived artifacts retain the [MIT license](axios-LICENSE.txt).
