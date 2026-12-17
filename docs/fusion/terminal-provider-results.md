# Terminal-width repair: small-model comparison

Luna used one corrective round and passed the public probe, all 97 original
suite tests, and all 98 canonical suite tests. Sol-low passed the public probe
and originals but failed the canonical short-text truncation check. This is a
correctness win on one development task. It does not pass the predeclared
matched-quality cost target, which required both arms to be accepted.

Luna cost $0.001896 including discovery, versus $0.010258 for the rejected
Sol-low candidate: 81.5% less observed cost and 74.8% less cache-neutral cost.
Those ratios compare an accepted candidate with a rejected one; they are not
an equal-quality efficiency estimate.

| Arm | Repair calls | With discovery | Cache-neutral with discovery | Worker and public-check time |
| --- | ---: | ---: | ---: | ---: |
| Luna-low | 2 | $0.001896 | $0.002362 | 20.656 s |
| Sol-low | 1 | $0.010258 | $0.009384 | 11.807 s |

These are gateway client estimates, not provider invoices. Cache-neutral costs
include the discovery calls at $0.001352 per arm, rather than their observed
$0.000734. See [cost accounting](cost-accounting.md). Luna's first draft
failed compilation; the repair passed without fallback. Sol-low passed the
public probe on its first draft, then failed canonical grading. The cheaper
workflow was 75% slower in this draw. Times exclude
shared discovery and later full grading. New settled inference for the pair was
$0.010686 across three calls; the separate native reservations below remain
additional research overhead. Verification compute is not priced.

The fixed comparison uses [CLI issue 431](https://github.com/cli/cli/issues/431),
where listing pull requests panics while truncating a table on a narrow terminal.
Both arms receive the same original issue, discovered `utils/table_printer.go`,
eight public cases, line-range format, boundary preservation and one allowed
repair round. Each workflow can use a fresh Sol-medium fallback. The earlier
Luna discovery costs $0.000734 and is charged to each standalone workflow.

The public probe checks rendering without a panic at widths 1, 2, 3, 5, 10, 20
and 80, and preservation of all fields at width 120. Its
[exact source](../../benchmarks/fusion/probes/cli-narrow-terminal_test.go) runs
as `utils/fusion_behavior_test.go` in source revision
`02b4ab5be3d3c0002876a8be65186c0cc8f2a024`.

## Qualification boundaries

The dataset reference still panics at widths 1, 2, 3 and 5. That failed
qualification is retained. An independent positive control qualified the same
public probe by guarding nonpositive and short truncation widths; neither its
code nor the dataset patch was included in model input. This public requirement
is stronger than the dataset reference, and the two are reported separately.
An earlier probe also required a full seven-character identifier at width one;
that unjustified assertion was removed before this comparison. Its old result
is retained, rather than reclassified as a pass.

Full grading reuses four hash-bound source qualification phases and runs each
sealed candidate against both unchanged original tests and canonical tests.
The source qualification has 97 original and 98 reference passing identities.
The canonical regression contract requires both `TestFuzzyAgo` and
`Test_ttyTablePrinter_truncate`. Original test preservation, complete package
execution and the public probe are mandatory; a cheap invalid output is not a
success.

Luna's canonical run passed all 98 tests. Sol-low failed
`Test_ttyTablePrinter_truncate`: it produced dots where the expected two-character
prefix was required. All 97 original identities passed in both arms. This
exposes a public-probe gap: checking for panics and wide-column preservation did
not establish short-column content semantics. No canonical feedback was sent
back to either model, and neither candidate was revised after grading.

The candidate files were sealed before reading canonical results. All four
fresh full-suite containers were removed after hash and test-identity checks.
One pair is insufficient to infer a general success rate or a causal benefit
from the repair round. The stronger control's failure is retained; another draw
was not substituted to make the cost comparison qualify.

## Native-provider attempts

A preceding Haiku comparison stopped after its first native request returned
HTTP 400. A separate minimal 32-token transport smoke, without a schema or effort
setting, also returned HTTP 400 with `invalid_request_error`. The Sol control
never ran in that comparison. No Haiku quality or efficiency result is claimed,
and the original benchmark request was not retried.

Neither response supplied qualified usage. Their full $2.005200 combined
reservation remains held, separately from settled model costs. HTTP status is
not evidence that an attempted call was free. The transport failure's exact
cause remains unresolved; synthetic unit tests do not establish live provider
availability.

The [machine-readable report](../../benchmarks/fusion/terminal-provider-report.json)
records decisions, cost estimates, candidate seals and grading receipt hashes.
This is a development comparison on one task, not evidence for changing default
routing or claiming a general improvement over strong models.
