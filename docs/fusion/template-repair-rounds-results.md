# Additional repair rounds: template trial

A prospective three-arm trial did not establish a gain from additional repair
rounds. The two-round tiny-model arm failed its public checks. The one-round
arm and Sol-low control passed the public probe and all 2,713 original tests,
but both failed canonical grading. No arm counts as accepted benchmark success.

## Fixed comparison

The frozen task was [CLI issue 1553](https://github.com/cli/cli/issues/1553),
which asks to select an issue template when creating an issue. All arms used
the same issue, declared public requirements, discovered source windows,
line-range edits, boundary preservation and candidate-coordinate repairs.
The existing discovery cost was charged equally to each standalone workflow.
Each fallback was a fresh Sol-medium request.

| Arm | Allowed repair rounds | Actual calls | Repair estimate | With discovery | Public / full original / canonical |
| --- | ---: | ---: | ---: | ---: | --- |
| Sol-low | 2 | 1 | $0.022816 | $0.024437 | Pass / pass / fail |
| Luna-low | 1 | 3 | $0.029207 | $0.030828 | Pass / pass / fail |
| Luna-low | 2 | 4 | $0.023692 | $0.025313 | Fail / not graded / not graded |

These are gateway client estimates, not provider invoices. New inference cost
was $0.075715 across eight calls. The $0.001621 discovery ran earlier and was
reused; its cost is counted in each standalone comparison. Verification compute
is not priced. Model order was Sol-low, one-round Luna, then two-round Luna.
The independent stochastic drafts do not isolate a causal effect of the option.

The one-round repair was rejected for invalid line coordinates and used its
fallback. In the two-round arm, all three small-model drafts still failed
compilation; its final fallback response was truncated and rejected. Its lower
observed cost than the one-round arm therefore does not represent a gain.
It cost 3.6% more than Sol-low including discovery; cache-neutral cost was
69.4% higher. Worker-plus-verification times were 27.442, 58.639 and 71.168
seconds, respectively, excluding discovery and later full grading. The corrected
cache-neutral calculation includes discovery at $0.003022 per arm, versus
$0.001621 observed; see [cost accounting](cost-accounting.md).

## Qualification limits

The original, canonical-negative, canonical-reference and preservation
qualification phases were reused with their source, row, patch, runtime and
receipt hashes checked. Four new full-suite phases tested original and
canonical behavior for the two public-passing arms. Source remained read-only
and unchanged, and all four new containers were removed. The reused canonical
reference passed 2,726 tests with 124 declared regression identities.

The canonical bundle adds requirements for PR creation and shared template
selection. Those packages are outside the discovered editable file,
`pkg/cmd/issue/create/create.go`; their new tests could not compile. The
canonical issue-template cases also failed assertions, so the scope mismatch
is not a claim that either candidate otherwise satisfies the entire bundle.
Missing identities in packages that did not compile are not additional
observed behavioral regressions.

The supplied resolved issue describes issue creation; the dataset's evaluator
also retains a PR title describing issue **and** PR creation. PR metadata stays
outside actor input. Neither the test bundle nor the sealed candidates was
rewritten, and no withheld API details were fed back into the models.

A prepared Haiku comparison was held at zero calls after this mismatch was
identified. Trying another model with the same restricted edit scope would
not resolve the unreachable PR-package requirements. Future trials must check
scope reachability before paying for generation, while retaining rejected
tasks in the study's coverage accounting.

The [machine-readable report](../../benchmarks/fusion/template-repair-rounds-report.json)
contains costs, decisions and receipt hashes. The bounded-round capability
remains opt-in; this trial does not justify changing routing defaults or
claiming generalization from the earlier [mapping result](mapping-development-results.md).
