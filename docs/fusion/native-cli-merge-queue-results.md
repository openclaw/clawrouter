# Native CLI comparison: behavior checks pass, official wording does not

Both models passed the six public merge-queue behavior cases and all49 original
test events in the merge package. Both failed the same one of50 official test events because their
error messages did not contain the exact reference text. These remain rejected
official results. No direct revision or critic ran, so this case provides no
comparison of the two repair workflows.

[Machine report](../../benchmarks/fusion/cli-merge-queue-report.json).

| Initial model | Original events | Public cases | Official events | Cost, USD |
| --- | ---: | ---: | ---: | ---: |
| OpenAI Luna | 49/49 | 6/6 | 49/50; rejected | 0.004797 |
| OpenAI Sol | 49/49 | 6/6 | 49/50; rejected | 0.096621 |

The public suite emits seven Go test events: six leaf cases and their parent.
Two physical calls cost **$0.101418** in gateway client estimates, not invoices.
The planned policy would try a direct Luna revision and a Sol critic followed
by Luna revision after a visible failure. Since the initial Luna passed those
checks, the extra calls were skipped. All candidate selections were sealed
before official grading. Do not report this as a successful policy merely
because visible checks passed, or as a measured critic improvement.

## The specification gap

The [task](https://github.com/cli/cli/pull/10074) rejects branch deletion when a
pull request uses a merge queue. The supplied model instruction required an
actionable error mentioning the flag and queue. The original PR description
also contained a specific example message, but the paraphrased instruction did
not preserve that text. The official regression asserts that exact substring.

Both candidates reject the operation with an actionable message; neither uses
the required wording. That is the sole recorded official failure. Passing the
six public cases does not establish every possible behavior. The lesson for
future task preparation is to preserve the original statement and examples
alongside the explicit scope, rather than silently losing observable details.
No prompt, test or score was changed after this outcome.

This was the second row of a fixed, three-row CLI selection based on a seeded
ordering and long descriptions. Description length is not proof of task
difficulty. The first row, extension-update notifications, was excluded before
inference because its reference violated a frozen disabled-notification check.
The remaining autolink-creation row is not included in these results.

## Reproduction

Use `cli/cli` base `5e9283c70ced3b17f755374e908f967dabd9ecb1`, Go1.23.5,
Linux arm64, `CGO_ENABLED=0` and `TZ=UTC`. The repository's `go.mod` and `go.sum`
bind dependencies. An [MIT license copy](cli-LICENSE.txt) is retained.

Apply a candidate patch from the machine report, copy the public fixture to
`pkg/cmd/pr/merge/fusion_public_test.go`, and run:

```sh
go test -count=1 -vet=off -run='^TestFusionQueueDelete$' ./pkg/cmd/pr/merge
```

Remove that added public fixture to reproduce preservation separately with
`go test -count=1 -vet=off ./pkg/cmd/pr/merge`. For official grading, additionally
apply the published official-test patch. The candidate and reference patches
each apply independently to the base; do not apply them together.

The recorded native runs disabled networking and used read-only source,
toolchain and dependency mounts. Every run received its own writable cache
cloned from a seed built only from the original source. Exact test rosters,
source hashes, selection and container retirement were checked. These were compiled Go package tests with mocked HTTP and Git interactions,
not a live GitHub merge. The report includes artifact hashes. No production routing or deployment changed.
