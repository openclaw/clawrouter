# Public-test-aware review: first eligible Express result

On the first eligible task in a new fixed Express cohort, cheap-only,
failure-only review and always-review all passed the targeted checks. The
critic returned an admitted empty review, so it made no repair. Always-review
cost $0.006590 versus the strong control's $0.036431: 81.9% lower, or 81.7%
cache-neutral. It added $0.004619 over cheap-only without a quality gain here.

The [report](../../benchmarks/fusion/express-hostname-report.json) records costs,
selection, qualification and artifact hashes. This follows the
[Axios verification miss](axios-formdata-results.md), where a blind critic fixed
one edge case but left the official failure unresolved. This trial gave the
critic the frozen public-test source as well as the task and candidate window.

## Fixed sequence and exclusion

The four Express records were ordered by a fixed hash seed before task bodies
or reference content were inspected. The source dataset is pinned to revision
`56ff018c04a38e27ada1e9d0a6d5839a51f88f0d`; its 995,502-byte shard was downloaded
once and verified against Git blob `a5ebbb9a124738b0fb3c21d6e04c839cdce6c017`.
A bounded scan of 106,577 known local fusion artifact files found no prior
instance/base match. This is not a training-contamination check.

The first row, [Express #3695](https://github.com/expressjs/express/pull/3695), was
excluded before inference. Its frozen contract overreached: it required generic
Promise-returning handlers and thenables, while the issue and reference address
declared `async` functions. Baseline public checks passed 9/14 and reference
11/14; both passed 47 original tests. The three extra requirements remained
failing. The tests were not weakened after reference access, and the row was not
silently replaced or counted as a model result.

The [exclusion record](../../benchmarks/fusion/express-async-scope-qualification.json),
[fixture](../../benchmarks/fusion/express-async-scope-public.mjs),
[reference](../../benchmarks/fusion/express-async-scope-reference.patch) and
[dependency lock](../../benchmarks/fusion/express-async-scope-deps.package-lock.json)
retain that boundary. No model call was made for the excluded row.

## Hostname comparison

The second row is [Express #3495](https://github.com/expressjs/express/pull/3495),
fixing `req.hostname` when trusted `X-Forwarded-Host` contains multiple hosts.
Base: `8da51108e7bb501344c537d3f1f846a7477ae329`. The frozen public checks select
the first host, remove separator whitespace, and preserve trust checks, ordinary
Host fallback, ports, IPv6 and header immutability.

The baseline passed syntax and 56 original tests, but only 8/16 public and 57/59
combined official/original tests. The runtime reference passed all gates. Its
History.md entry was excluded from the runtime candidate.

| Path | Logical calls | Model cost | Cache-neutral | Public | Official + original |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cheap / failure-only policy | 1 | $0.001971 | $0.001631 | 16/16 | 59/59 |
| Always-review policy | 2 | $0.006590 | $0.005427 | 16/16 | 59/59 |
| Strong control | 1 | $0.036431 | $0.029634 | 16/16 | 59/59 |

Both generated candidates passed syntax and a separate run of all 56 originals.
The 59-test roster includes those 56; the counts are not independent. Source
reviews found no P0–P2 issue in either candidate within the frozen scope.

There were three actual calls, costing $0.043021. Cheap output was shared by
both policies; do not sum the table's overlapping logical paths as physical
spending. The critic had the unchanged task, candidate window and frozen public
fixture. It did not receive the reference, official tests, hidden output, human
findings or the strong candidate. Invalid or unavailable review would have
triggered a strong fallback. All selections were sealed before official grading.

All new charges settled; the campaign had $38.562188 remaining. These are
client-side usage estimates, not invoices, and exclude local execution,
orchestration and independent review. No latency claim or default promotion is
made. The two later fixed records were still pending when this report was written.

## Reproduce

Start with a clean checkout at the hostname base. Apply either the
[cheap](../../benchmarks/fusion/express-hostname-cheap.patch) or
[strong](../../benchmarks/fusion/express-hostname-strong.patch) patch. The
[runtime reference](../../benchmarks/fusion/express-hostname-reference.patch) is
provided separately. Install the [manifest](../../benchmarks/fusion/express-hostname-deps.package.json)
and [lock](../../benchmarks/fusion/express-hostname-deps.package-lock.json) in an
isolated directory using `npm ci --ignore-scripts --omit=dev --omit=optional`.
Expose that `node_modules` to the checkout and copy the
[public fixture](../../benchmarks/fusion/express-hostname-public.mjs) to
`fusion_public.mjs`.

```sh
node --check lib/request.js
FUSION_SOURCE_ROOT="$PWD" node --test --test-reporter=tap fusion_public.mjs
node node_modules/mocha/bin/mocha.js --no-config --no-package --reporter json \
  --require should --require ./test/support/env \
  test/req.hostname.js test/Router.js test/Route.js
```

Apply the [official tests](../../benchmarks/fusion/express-hostname-official-tests.patch)
and repeat the Mocha command for the 59-test roster. The async exclusion has its
own [dependency manifest](../../benchmarks/fusion/express-async-scope-deps.package.json)
and lock; use its pinned base, fixture and reference separately.

Qualification used cached Linux/arm64 Node 24.22.1, read-only source/dependency
mounts, nonroot execution and no network during tests. The hostname case retired
17 containers and 16 temporary test workspaces. Mocha 10 replaces upstream 5.2.0
for this focused harness; baseline and reference qualification establish only
this selected compatibility. Source had no lockfile, so dependency resolution
was frozen before testing. Raw captures remain private. This is not a full
Express suite or official Multi-SWE-bench score. Express-derived artifacts
retain the [MIT license](express-LICENSE.txt).
