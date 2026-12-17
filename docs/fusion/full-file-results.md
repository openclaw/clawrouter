# Full-file output removes an edit-format failure, not the need for a baseline

The completed full-file comparisons pass through the initial Luna answer. No
critic or revision was needed. This supports cheap-first routing on these small
tasks; it does not demonstrate a gain from combining models.

[Machine cohort report](../../benchmarks/fusion/full-file-cohort-report.json).

| Task | Qualification | Visible / official checks | Luna cost, USD | Sol cost, USD |
| --- | --- | --- | ---: | ---: |
| [Week boundaries #379](https://github.com/iamkun/dayjs/pull/379) | Independent property | Both: 31 / 16 | 0.002432 | 0.045434 |
| [Strict meridiem #1321](https://github.com/iamkun/dayjs/pull/1321) | Corrected fixture | Both: 85 / 71 | 0.002118 | 0.034749 |
| [Swedish ordinals #745](https://github.com/iamkun/dayjs/pull/745) | Upstream reference | Both: 42 / 20 | 0.000639 | 0.008069 |

The six physical calls cost **$0.093441**. All three initial Luna candidates
passed; all three Sol controls passed. None exercised the repair branch. The
Swedish contract preserves the existing suffix choices and tests literal
rendering; it does not introduce a new rule for teen-number grammar.

The frozen policy returns complete files from Luna at medium reasoning effort.
An admitted candidate that fails visible checks triggers a Luna low-effort
critic and Luna medium-effort full-file revision. Sol independently receives the
same original files and public tests. The limit is four calls, 8,192 output tokens
per call, and separate 32 KiB critic/revision contexts. Selection uses visible
checks, then the selected candidates are sealed before official grading.

Costs are gateway client estimates, not invoices. The policy and Luna-first
baseline share calls; physical comparison spending includes the independent
Sol control. These small historical repository tasks may appear in training
data. Neither contamination freedom nor production routing performance is
established. No default or deployment changed.

## Keep the qualification differences visible

The four rows were selected in fixed order at positions17–20 of the existing
cohort, before inspecting their bodies. Arabic meridiem #1954 was excluded before
inference without replacement: the upstream reference failed all seven frozen
noon-boundary checks, passing49/56 public checks despite49/49 official checks.

Week boundaries uses an **independent-property** qualification. Its public
contract was frozen before the reference was read. The reference passed15/16
public checks but moved Sunday forward when Monday was the first day of the
week. The public contract was retained. A separate validation witness replaces
two raw weekday differences with a modulo-seven difference and passes the
original, public and official suites. Both reference and witness patches are
published. The witness was never supplied to a model. This row must not be
pooled as an unmodified upstream-reference result.

Strict meridiem uses **upstream-reference-with-fixture-correction**. After reading
the reference but before inference, two Spanish test inputs changed `enero` to
the source locale's `Enero`. Expected values and the14-test roster were unchanged.
The original fixture is also published. This is a disclosed input correction,
not a blind unchanged-fixture result.

## A successful repair diagnostic

The earlier partial-date task had a failed line-edit candidate and a captured
critic. A single subsequent Luna call returned complete source and passed61
original,12 public and63 official checks, costing$0.001746. It establishes that
this full-file response path can carry a successful repair. It reuses a known
failure, so it is neither fresh evidence nor a causal comparison against the
earlier protocol. Its cost is excluded from the fresh cohort totals.

[Diagnostic report](../../benchmarks/fusion/full-file-known-case-report.json)
and [candidate patch](../../benchmarks/fusion/full-file-known-case-repair.patch).

## Reproduction

Each task's report names the exact base, public fixture, candidate patches,
reference patch and official test patch:

- [Week boundaries](../../benchmarks/fusion/full-file-week-start-report.json).
- [Strict meridiem](../../benchmarks/fusion/full-file-strict-meridiem-report.json).
- [Swedish ordinals](../../benchmarks/fusion/full-file-swedish-ordinal-report.json).

Apply a candidate to its exact upstream base. Use Node24.22.1 on Linux arm64,
`BABEL_ENV=test`, `TZ=UTC`, Jest22 in band without cached transforms, and
`^dayjs$` mapped to `src/index.js`. Set `FUSION_SOURCE_ROOT` to the checkout.
Run the preservation files listed in `sourceContract`, then the published public
fixture. Apply official test patches only after selection. Week boundaries uses
the [ordinal dependency manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json)
and lock, as does Swedish ordinals; strict meridiem uses the
[custom-format manifest](../../benchmarks/fusion/dayjs-custom-format-deps.package.json)
and lock. The [upstream MIT license](dayjs-LICENSE.txt) is retained.
The known-case diagnostic uses the already published
[partial-date public fixture](../../benchmarks/fusion/finding-window-partial-date-public.test.js)
and [official test patch](../../benchmarks/fusion/finding-window-partial-date-official-tests.patch).

## Replay the comparison without inference

The optional [autoresearch-swarm](https://github.com/vincentkoc/autoresearch-swarm)
recipe reads published reports and minimizes the historical cost of candidates
that passed visible and official checks. It validates the report hash and
refuses failed candidates. It makes no model calls and trains nothing.

With a separately installed framework, run from this repository:

```sh
research swarm run benchmarks/fusion/full-file-replay.yaml --db /your/private/replay.sqlite
```

Qualified with framework commit `b228336f27c66c08168cc73a7f8758461ce8a12c`:
two attempts, zero failures, Luna selected at2,432µUSD versus Sol45,434µUSD.
Resuming the same database kept the attempt count at two. This is explicitly
`evaluation_mode: smoke`, not a calibrated search, fresh evaluation or additional
quality result. Keep a separate campaign/database for future model experiments.
