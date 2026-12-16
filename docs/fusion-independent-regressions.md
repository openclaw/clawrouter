# Independent repository repair regressions

This cohort adds two different correctness problems to Fusion's development
coverage. It qualifies test inputs before paying for candidate repairs. It
contains no new model-performance result or default-routing recommendation.

The [fixture manifest](../benchmarks/fusion/independent-regressions.json) records
module versions, archive SHA-256 and Go module checksums, editable paths,
requirements, public regressions and separate full-only regressions. Obtain
original sources and fixtures from those exact archives; the manifest does not
vendor their implementations or contain reference fixes.

## Tasks

| Module | Requirement | Original / public / full top-level tests |
| --- | --- | ---: |
| [agnivade/levenshtein v1.2.1](https://github.com/agnivade/levenshtein/tree/v1.2.1) | Return exact edit distance beyond 65,535 code points, including reversed inputs, Unicode and shared edges. | 4 / 6 / 9 |
| [mattn/go-shellwords v1.0.12](https://github.com/mattn/go-shellwords/tree/v1.0.12) | Expand complete Unicode environment names and preserve adjacent Unicode text in braced, unbraced and quoted fields. | 19 / 21 / 23 |

Original counts include Go fuzz functions executed on their existing seed
corpus, not continuous fuzzing. Both tasks preserve public APIs and all original
test/fuzz function bodies. Their cases are prospective requirements on old
snapshots. Neither repository nor source is claimed unseen by earlier campaign
requests, model training or the wider public.

Levenshtein's original test file imports two external implementations solely
for comparison benchmarks. The compiled test view removes the contiguous
`BenchmarkSimple`/`BenchmarkAll` region and those two imports. Every original
`Test` and `Fuzz` body remains byte-identical, and `go.mod` is unchanged. Those
comparison benchmarks are not qualified. The manifest records source and
compiled-view hashes for this transformation.

Shellwords' original tests execute the real Go CLI and change directory into
`_example`. Its unmodified `_example/pipe.go` fixture is identified by path and
hash in the manifest. Use the fixture and real toolchain when running this
suite; skipping these tests or replacing `go` with a stub would change the
qualification.

## Qualification

The native runner uses Go 1.27.3 to cross-compile Linux ARM64 tests, then runs
binaries in fresh restricted containers with no network. Distance uses the
existing Node base image; shellwords uses the existing image containing the
real Go 1.27.3 CLI. The compiler workspace is local and temporary. Only one
container runs at a time. Tests and reference source are frozen before each
qualification phase; no model sees a full-only regression through this runner.

An initial shellwords original-suite check completed but failed four tests
because the Node-only image lacked its fixture and Go CLI. That failure is
retained. The selective continuation changes runtime inputs, preserves the
original tests, and reuses the five completed distance receipts by hash.
No distance test is rerun to repair the shellwords environment. No source,
dependency, image or toolchain download is required.

The manifest exposes full-only regression code for reproduction. An evaluation
must give a model only its instruction, declared source and public regressions;
it must fix all selections before running full-only grading. Published tests
are development coverage, not a secret or contamination-free benchmark.

All original tests passed in the qualified runtimes. Baseline public/full checks
failed only the new regressions. Both reference public/full checks passed, with
32 full top-level tests in total and no skips. There were ten qualification
checks plus the earlier failed shellwords environment check: eleven native
checks, zero model calls and zero new inference cost.

[Qualification receipts summary](../benchmarks/fusion/independent-regressions-qualification.json)
retains every qualified outcome, phase timing, receipt hash and the initial
runtime failure. Five distance receipts were reused, not re-executed. Successful
qualification was recorded after compiler-workspace cleanup; every sandbox was
removed by the native runner before its check returned.

This establishes baseline-failing/reference-passing regression coverage. It does
not establish that a model can fix either task or that Fusion beats one model.
The next comparison must retain these original tests, use matched source views,
include full verification and cleanup costs, bind attempts to receipts, and
account for every model call under the remaining campaign budget. The private
runner is not included; the manifest and summary provide reusable fixtures and
source identities, not a turnkey independently runnable benchmark.
