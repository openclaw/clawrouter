# Scoped repair: gist deletion did not transfer the gain

The next frozen cohort task did not reproduce the mapping cost gain. On
[CLI issue 7517](https://github.com/cli/cli/issues/7517), the tiny-model workflow
cost 19.3% more than direct Sol-low, including discovery. Both arms passed all
3,153 original tests and the three public cases. Both failed canonical
compilation, so neither counts as accepted benchmark success.

## Fixed comparison

The task asks for deleting a gist file with `-d`. Tiny-model discovery selected
one editable file and two read-only context files. Both arms received identical
issue/public requirements and discovered context, used line-range edits with
boundary preservation, and could make one same-model repair before a fresh
Sol-medium fallback. The control's worker and repair effort were low.

| Arm | Repair calls | Repair estimate | With discovery | Outcome |
| --- | ---: | ---: | ---: | --- |
| Luna-low workflow | 3 | $0.027137 | $0.029719 | Public/original pass; canonical compile failure |
| Sol-low control | 1 | $0.022334 | $0.024916 | Public/original pass; canonical compile failure |

These are gateway client estimates, not provider invoices. Discovery actually
ran once: 11 calls costing $0.002582. Each standalone arm is charged that same
amount for comparison. Verification compute is not priced. The repair-cache-neutral ratio with discovery held at its observed cost was
1.196, also a loss. Discovery usage receipts were not retained, so the fully
cache-neutral workflow ratio is unknown; see [cost accounting](cost-accounting.md).

The cheap draft failed compilation. Its repair compiled but still included
an unchanged file in the update payload alongside the deleted file. That
violated the declared public probe, and the fresh Sol-medium fallback passed.
The cheap workflow took 23.336 seconds including local verification. The
[machine-readable report](../../benchmarks/fusion/gist-delete-development-report.json)
contains both arm timings; they exclude shared discovery and later full grading.

## What qualification showed

Original source, canonical-empty negative and canonical reference runs
qualified on the cached, pinned offline Go runtime. The reference passed
3,158 tests. All seven full-suite phases preserved the source and completed
exact-container cleanup. Candidate original runs retained all 3,153 passing
identities and the same two skips.

Canonical tests require an internal `EditOptions.RemoveFilename` field that is
not named in the issue. Both sealed candidates used another field, causing the
patched test package to fail compilation. The canonical phase consequently
cannot establish the added behavior assertions, including its mutually
exclusive flag cases. Missing test identities in that failed package are not
additional observed behavioral regressions. No candidate was renamed, no test
was rewritten and no canonical detail was fed back into a model.

The independent public probe is narrower: explicit named deletion, target-only
null update payload, missing-file rejection and no editor call. It accepts
legacy POST or PATCH, so it does not qualify wire-method conformance. It also
specified a `--delete` alias beyond the issue's `-d`; that extra convention
must not be treated as a requirement of the original benchmark. Interactive
selection and flag combinations need separate coverage.

A planned one-call second-feedback pilot was not executed because its
predeclared gate required canonical acceptance of both prior arms. The failed
gate remains recorded. A future exploratory study may investigate whether a
second cheap correction avoids fallback, but it cannot retroactively turn this
pair into a win.

This result limits the [mapping result](mapping-development-results.md): keep
the recipe opt-in and test more distinct tasks before changing default routing.
