# Branch README repair comparison

Both arms passed both public cases, all 769 original suite tests, and all 771
canonical suite tests. The Luna workflow with fallback cost $0.021305 versus
$0.044427 for Sol-low: 52.0% less at observed prices. Fully cache-neutral costs
were $0.019371 and $0.038020: 49.1% less, just short of the required 50%.
The predeclared target is not claimed as met.

| Arm | Calls | With discovery | Fully cache-neutral | Worker and public-check time |
| --- | ---: | ---: | ---: | ---: |
| Luna-low with Sol-medium fallback | 4 | $0.021305 | $0.019371 | 44.147 s |
| Sol-low workers and repair | 3 | $0.044427 | $0.038020 | 28.993 s |

The cheap arm's initial work and one repair still failed compilation; its
fresh fallback passed. The control repaired one compiler failure without
fallback. The cheaper workflow took about 52% longer in this draw. Both costs
include the earlier $0.001248 discovery; the neutral column reprices discovery
at $0.002212. New settled model cost was $0.063236 across seven calls. Shared
discovery and subsequent full grading are excluded from the timing column.

This comparison revisits [CLI issue 1728](https://github.com/cli/cli/issues/1728),
which asks `gh repo view` to show the README from a selected branch. Both arms
use the same original issue, public requirements, discovered editable files
(`view.go` and `http.go`) and selected read-only test windows. One arm uses
Luna-low file workers; the other uses Sol-low file workers. Each may correct
up to two files once, followed by a fresh whole-scope Sol-medium fallback.

The [public probe](../../benchmarks/fusion/probes/cli-branch-readme_test.go)
checks the default branch and an explicit branch containing a slash, the HTTP
`ref` query and displayed README/description. It accepts either flag syntax
or the alternative repository argument syntax proposed in the original issue.
Its source revision is `2ee06480e5ea17a703f37679eaa24cf4b9a08210`.

## What changed since the earlier attempt

The earlier comparison stopped when its full-suite verifier treated an
unused-import compiler failure as incomplete execution. That outcome and its
cost remain recorded. The new package-scoped verifier replays those exact
rejected files, recognizes a compiler failure and accepts the qualified
positive reference with all 25 original package identities plus the public
probe. It does not turn a compilation failure into a passing candidate.

Compiler feedback is assigned only when a diagnostic starts with an owned
file path. Unlocalized failures reach fallback without invented file ownership.
The full grader requires exactly one candidate for each of the two editable
files and preserves all original tests. These changes were checked before
paid execution or full grading, respectively.

## Scope and evidence

Original and canonical full-repository tests remain separate from the public
probe. Four existing source-qualification phases are reused only after their
source, row, patch, runtime and receipt hashes match. Candidate files are sealed
before canonical grading. Neither reference patches nor canonical feedback
enter a model request. No model reroll or changed test requirement replaces a
failed outcome.

Token costs are gateway estimates, not provider invoices. Local verification
compute is not priced. The earlier discovery cost is charged to each workflow.
This is one development pair, not a general routing result.

The original calculation neutralized repair calls but left discovery cached,
producing a ratio of 0.4967. The corrected full-workflow ratio is 0.5095.
Both are retained under explicit names in the
[machine-readable report](../../benchmarks/fusion/branch-repair-report.json);
see [cost accounting](cost-accounting.md). The correction changed no output,
test or actual cost. No extra draw was used to make the target pass.

All four fresh full-suite containers were removed after source and receipt
checks. This pair establishes that both workflows can complete this task and
shows a measured cost/latency tradeoff; it does not justify default routing.
