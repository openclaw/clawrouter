# Full candidate context: one successful diagnostic repair

The opt-in full-after critic found the inherited-cache-key defect missed by the
earlier changed-region review. One revision then passed all three reserved-key
checks, alongside 20 untouched original tests, 10 public checks and 22 official
checks. The two new calls cost $0.022207. This is a useful diagnostic result on
a known failure, not a new prospective benchmark success or proof that context
alone caused the improvement.

The [earlier cohort](express-review-cohort.md) and its frozen scores are unchanged.
Cheap, reviewed and strong candidates originally passed the frozen suites; all
three failed the later reserved-key probe. The new experiment reused the exact
cheap candidate and its retained initial verification. It did not regenerate the
initial answer or rerun the strong control.

## What changed

The [opt-in implementation](https://github.com/openclaw/clawrouter/pull/1969)
supplied the complete editable candidate file. The earlier critic saw a
3,594-byte changed-region projection in a 9,876-byte wire request. The diagnostic
used 19,448 bytes of source context in a 26,373-byte wire request, still within
the same 32,768-byte cap. Both requests used the same task, frozen public-test
source, model and low reasoning effort. No reference, official tests, posthoc
probe, human findings or strong candidate entered either critic request.

The critic identified that custom keys such as `constructor`, `toString` and
`__proto__` could retrieve inherited properties of the plain cache object. The
revision checks for an own property on lookup and uses `Object.defineProperty`
on insertion. This preserves the cache object while safely storing `__proto__`.
Independent source review found the prior defect closed and no new P0–P2 issue
within the custom-key contract.

## Result and costs

| Observation | Earlier cheap candidate | Full-after diagnostic revision |
| --- | ---: | ---: |
| Untouched originals | 20/20 | 20/20 |
| Frozen public checks | 10/10 | 10/10 |
| Official checks | 22/22 | 22/22 |
| Later reserved-key probe | 0/3 | 3/3 |
| Critic findings | 0 in earlier review | 1 |

Counts overlap; they are not independent tasks. The original preservation suite
ran separately because the official patch refactors some original test bodies.
The selected revision was sealed before either official or reserved-key grading.
All five new native runs used the existing qualified dependencies and cached
Node 24.22.1 Linux/arm64 image, read-only source/dependency mounts, disabled
networking and exact owned-container cleanup. No download or new compute
resource was required.

| New call | Estimated cost |
| --- | ---: |
| Sol low-effort critic | $0.021069 |
| Luna medium-effort revision | $0.001138 |
| Incremental total | $0.022207 |

Adding the reused cheap call's historical $0.002062 gives a hypothetical
cheap-plus-full-review path of $0.024269. That is an accounting comparison, not
a newly observed end-to-end run. The prior failed critic and independent strong
control remain real campaign spending; none is erased. Costs are gateway usage
estimates, not invoices. Local execution and source-review costs are excluded.
The remaining campaign budget is $38.456071, with the new calls settled.

## Reproduce and interpret

The [structured report](../../benchmarks/fusion/express-full-context-report.json)
records hashes, context coverage, the critic finding, accounting and limitations.
Apply the [candidate patch](../../benchmarks/fusion/express-full-context-candidate.patch)
to Express `dc538f6e810bd462c98ee7e6aae24c64d4b1da93`. Reuse the qualified
hostname dependency manifest/lock and follow the cache-case commands in the
[cohort reproduction instructions](express-review-cohort.md#reproduce-and-interpret).
Then run the [reserved-key fixture](../../benchmarks/fusion/express-view-cache-posthoc.mjs)
with `FUSION_SOURCE_ROOT` pointing to that patched tree. Express-derived material
retains the [MIT license](express-LICENSE.txt).

This case was chosen after the defect was known to the experimenter. Excluding
that knowledge from the request is useful but does not restore prospective
selection. The later model call is stochastic, so this one comparison cannot
isolate context size as the cause. Raw captures remain private; hashes alone do
not reproduce billing. There is no full-repository, latency or official benchmark
claim. Default review mode remains unchanged. The next gate is a frozen fresh-case
comparison before promoting full-after review.
