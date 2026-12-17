# Native CLI creation: behavior passes, official tests cannot compile

Luna and Sol both created the two required Go files, registered the command,
passed all46 original test events and all eight public behavior cases. Both
were rejected by the official test overlay: it requires three internal struct
fields that neither implementation declares. No official assertion ran. These
are retained compile failures, not passing official scores.

[Machine report](../../benchmarks/fusion/cli-autolink-report.json).

| Initial model | Original events | Public cases | Official outcome | Cost, USD |
| --- | ---: | ---: | --- | ---: |
| OpenAI Luna | 46/46 | 8/8 | Compile failure; 0 assertions | 0.001964 |
| OpenAI Sol | 46/46 | 8/8 | Compile failure; 0 assertions | 0.032766 |

The public suite emits nine Go test events including its parent. Two physical
calls cost **$0.034730** in gateway client estimates, not invoices. The frozen
workflow would compare a direct Luna correction with a Sol critic followed by
Luna correction after a visible failure. Since the first candidate passed the
visible checks, neither correction nor critic ran. This result measures no
fusion-specific quality gain. The pooled call cost is not the cost of a
Luna-only policy.

## What was tested

The [task](https://github.com/cli/cli/pull/10362) adds
`gh repo autolink delete <id>`. The explicit scope contains one existing
registration file and two absent files under `pkg/cmd/repo/autolink/delete/`.
The creation contract binds their absence and the complete source inventory;
the harness does not manufacture empty original files. The full original task
statement and examples were included with the scope and visible tests.

Public checks cover deletion with `--yes`, confirmation using the fetched key
prefix, cancellation without deletion, noninteractive refusal without
`--yes`, noninteractive deletion with `--yes`, a missing ID, and404/500 errors.
The existing create/list/view tests remained unchanged.

The official overlay fails to compile because its tests directly assign
`Browser`, `AutolinkDeleteClient` and `AutolinkViewClient` on `deleteOptions`.
Those internal fields are absent from both generated implementations. The
public behavior checks exercise the command through mocked HTTP and prompt
interactions and do not require that internal layout. Keep both observations:
the declared behavior passed, and the frozen official evaluation rejected both
candidates. No tests or model output were changed after seeing that result.

## Qualification limits

This is a **feature-only reference subset**, not an unmodified whole-PR SWE
score. Before inspecting the reference, the protocol restricted production
changes to the three declared files and official tests to the new delete
package. The upstream PR also changes formatting and wording in other
commands; those source and test hunks were excluded. The machine report lists
the included and excluded paths.

One public fixture correction occurred after reference inspection and before
inference. Its original version incorrectly required success output for a
noninteractive `--yes` invocation. The corrected fixture requires that output
only for interactive runs, while retaining noninteractive deletion and
no-prompt assertions. Both versions and the correction receipt remain in the
private evidence; the published fixture is the qualified version.

This completes the fixed three-row CLI cohort. The extension-update row was
excluded before inference because the reference failed the frozen contract.
The [merge-queue row](native-cli-merge-queue-results.md) passed visible behavior
but failed an exact official error-message assertion. This autolink row passed
visible behavior but failed official compilation. None demonstrates a fresh
fusion improvement.

## Reproduction

Use `cli/cli` base `0a05012ca6d6afc95f4d4ab63be0ceb0d99dfe0c`, Go1.23.5,
Linux arm64, `CGO_ENABLED=0` and `TZ=UTC`. Dependencies are bound by the base's
`go.mod` and `go.sum`; the [MIT license](cli-LICENSE.txt) is retained.

Apply one candidate patch from the machine report, copy the public fixture to
`pkg/cmd/repo/autolink/fusion_public_test.go`, and run:

```sh
go test -count=1 -vet=off -run='^TestFusionAutolinkDelete$' ./pkg/cmd/repo/autolink
```

Remove that fixture for original preservation checks:

```sh
go test -count=1 -vet=off ./pkg/cmd/repo/autolink/create ./pkg/cmd/repo/autolink/list ./pkg/cmd/repo/autolink/view
```

For the recorded official outcome, apply the official-test patch and test
`./pkg/cmd/repo/autolink/delete`. Apply the reference patch independently to the
base when reproducing reference qualification; do not combine it with a
candidate patch.

All recorded native runs disabled networking and used read-only source,
toolchain and module mounts. Each received an independent writable build cache
cloned from an original-source-only seed. Selection was sealed before official
grading. The report binds artifact and private receipt hashes. Raw responses
and native receipts are retained privately, so this is not a standalone raw
reproduction package. No production routing or deployment changed.
