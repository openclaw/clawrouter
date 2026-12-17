# Public-test-aware critic: completed Express cohort

The critic changed no candidate across three eligible fixed-order cases. It
added $0.015529 over cheap-only execution. Cheap, reviewed and strong paths all
passed the frozen test gates, but independent review found a shared cache-key
problem in the final case. This cohort does not establish a quality gain from
collaboration or justify enabling extra review by default.

The [cohort data](../../benchmarks/fusion/express-review-cohort.json) separates
physical spending, overlapping policy costs, frozen scores and later diagnostic
findings. The [first report](express-hostname-results.md) covers the hostname
case and the preceding exclusion.

## Results

| Case | Cheap / failure-only | Always-review | Strong | Critic result | Additional source audit |
| --- | ---: | ---: | ---: | --- | --- |
| Hostname | $0.001971 | $0.006590 | $0.036431 | empty | clear within scope |
| URL location | $0.002418 | $0.006612 | $0.040131 | empty | clear within scope |
| View cache key | $0.002062 | $0.008778 | $0.028389 | empty | shared reserved-key gap |
| Total logical path | $0.006451 | $0.021980 | $0.104951 | no revision calls | 2/3 clear |

The cheap calls are shared between policies. Nine actual calls cost $0.126931;
do not sum overlapping table columns as spending. Always-review cost less than
the strong path on this small cohort, but it cost more than cheap-only and did
not improve a frozen score. Costs are gateway usage estimates, not invoices.
Local execution, orchestration and independent source reviews are excluded.

The sequence was frozen before task/reference access. The first of four rows,
Express #3695, was excluded before inference because our public contract
broadened declared async-function support into general Promise/thenable support.
It remains in the four-case record as an exclusion, with no model outcome. Three
cases were evaluated; no row was replaced or rerolled.

Each eligible case allowed one Luna initial draft, one Sol low-effort grounded
review supplied with the frozen public-test source, at most one Luna revision,
and an independent Sol control. The critic returned an admitted empty review
in all three. Invalid or unavailable review would have used a strong fallback.
All selections were sealed before official tests. Reference code, official
tests, hidden output, human findings and the control candidate stayed out of
critic inputs.

## URL instance compatibility

[Express #5555](https://github.com/expressjs/express/pull/5555), at
`a1fa90fcea7d8e844e1c9938ad095d62669c3abd`, restores string conversion before
`res.location` performs string operations. Both models produced the same source
bytes. Their one shared artifact passed syntax, 22 original, 11 public and 23
combined official/original tests. The 23 includes the 22 originals; identical
artifacts reused verification instead of counting duplicate execution.

The [report](../../benchmarks/fusion/express-location-report.json) binds the
shared [candidate patch](../../benchmarks/fusion/express-location-candidate.patch),
[runtime reference](../../benchmarks/fusion/express-location-reference.patch),
[public fixture](../../benchmarks/fusion/express-location-public.mjs),
[official tests](../../benchmarks/fusion/express-location-official-tests.patch),
[dependency manifest](../../benchmarks/fusion/express-location-deps.package.json)
and [lock](../../benchmarks/fusion/express-location-deps.package-lock.json).

## View cache keys and the remaining gap

[Express #3870](https://github.com/expressjs/express/pull/3870), at
`dc538f6e810bd462c98ee7e6aae24c64d4b1da93`, adds a custom render cache key.
Cheap and strong candidates passed syntax, 20 untouched original tests, 10 public
checks and 22 official tests. The official patch refactors some original test
bodies, so the untouched original phase ran separately; counts overlap.

Independent source review then found the same P2 issue in both candidates:
reserved keys such as `constructor`, `toString` and `__proto__` can resolve to
inherited properties of the plain cache object instead of a View. A separate
three-case [diagnostic probe](../../benchmarks/fusion/express-view-cache-posthoc.mjs)
failed on cheap, strong and reference. The probe was authored after selection,
was never sent to any model, and does not rewrite the frozen score. It shows
why passing a narrow suite is insufficient to claim broad correctness.

The [report](../../benchmarks/fusion/express-view-cache-report.json) includes the
[cheap](../../benchmarks/fusion/express-view-cache-cheap.patch),
[strong](../../benchmarks/fusion/express-view-cache-strong.patch) and
[reference](../../benchmarks/fusion/express-view-cache-reference.patch) patches,
[public fixture](../../benchmarks/fusion/express-view-cache-public.mjs) and
[official tests](../../benchmarks/fusion/express-view-cache-official-tests.patch).
Its dependency graph reuses the hostname report's qualified manifest/lock;
no additional installation was performed.

## Reproduce and interpret

Apply one candidate to its pinned source, expose the corresponding isolated
`node_modules`, and copy its public fixture to `fusion_public.mjs`. Use Node
24.22.1 on Linux/arm64. For URL compatibility:

```sh
node --check lib/response.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  --require ./test/support/env test/res.location.js test/res.redirect.js
```

For the cache-key case:

```sh
node --check lib/application.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  --require should --require ./test/support/env test/app.render.js
```

Apply that case's official patch and repeat its Mocha command. Run the separate
reserved-key diagnostic with `FUSION_SOURCE_ROOT` pointing to the patched cache
case. All test phases used read-only source/dependencies, no network and nonroot
containers. The runner's creation-receipt cleanup gap was fixed in
[PR #1967](https://github.com/openclaw/clawrouter/pull/1967) before these two cases;
successful execution semantics were unchanged.

The remaining campaign budget is $38.478278. Raw model/native captures remain
private; published hashes do not independently reproduce billing. This is a
small historical-source experiment, with no training-contamination guarantee,
full Express qualification, latency result or official benchmark score.
Express-derived artifacts retain the [MIT license](express-LICENSE.txt).

The next experiment will test opt-in full candidate-file context within a strict
request budget. The current reviewer often sees a small diff window, which can
omit state such as cache initialization. This is a hypothesis to validate, not
a deployed improvement or a claim that wider context will solve the gap.
