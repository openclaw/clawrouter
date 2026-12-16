# Fixed line-range confirmation

This is a fixed four-pair confirmation of the earlier two-pair
[line-range comparison](fusion-independent-comparison.md#follow-up-line-range-edit-format).
All four new pairs and all six combined pairs are reported; earlier failures
remain included. These are repeated draws on two selected development tasks,
not six independent tasks.

The models, original source/context, public/full regressions, token limits,
efforts, fixtures, runtime, line-range encoding and repair policy are unchanged.
Luna workers use low effort; the Sol control and fallback use medium. Two
compiler workspaces serve fresh restricted sandboxes. All eight new selections
are fixed on 27 public tests before the 32-test full grading begins. The order
alternates candidate/control and control/candidate. No new image or source
download is required.

The frozen cap was 24 model calls and 58 native repository checks, with a
12,900,356-microUSD maximum reservation. The strict gate requires all four
candidate and control selections to pass full grading, lower candidate actual
and cache-neutral cost, and a faster candidate in every pair. The gate was
parameterized and checked offline before execution; a two-pair result cannot
qualify this four-pair run.

## Four new pairs

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 2 | 442 | 967 | 7,155.201 |
| 1 | Control | 32/32 | 2 | 50,102 | 70,970 | 80,514.429 |
| 2 | Candidate | 32/32 | 2 | 411 | 937 | 4,964.849 |
| 2 | Control | 32/32 | 2 | 16,042 | 36,910 | 32,298.167 |
| 3 | Candidate | No public-pass selection | 4 | 7,880 | 19,001 | 25,890.618 |
| 3 | Control | 32/32 | 1 | 8,956 | 19,390 | 15,804.815 |
| 4 | Candidate | 32/32 | 3 | 602 | 1,289 | 9,304.294 |
| 4 | Control | 32/32 | 2 | 14,922 | 35,790 | 28,666.235 |

New-run strict gate: **failed**. Full-pass selections: candidate 3/4; control 4/4. Candidate faster in 3/4 pairs. The run used 18 calls and 42 native checks; new estimated spend was 99,357 microUSD ($0.099357).

## All six pairs

| Arm | Full-pass selections | Calls | Cost (microUSD) | Cache-neutral cost | Route total (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Candidate | 5/6 | 15 | 10,921 | 24,159 | 58,504.494 |
| Control | 5/6 | 11 | 132,646 | 234,240 | 211,498.105 |

Across all six pairs, the candidate was faster in 5/6. Combined strict gate: **failed**. The initial failed control remains in this calculation.

[New-run audit](../benchmarks/fusion/line-range-confirmation.json) and
[six-pair summary](../benchmarks/fusion/line-range-six-pair-summary.json) retain
all outcomes and their source protocol identities. Route time includes model
calls, source journaling, coordination, and public verification/cleanup; later
full grading is separate. All attempts settle and compiler workspaces close
before the final audit. Costs are published-tariff client estimates, not invoices.

This confirmation measures the fixed policy on the same two exposed tasks.
It does not establish generalization or a causal effect of the encoding,
and it does not qualify mixed OpenAI/Claude execution. No routing default is
changed by this report.

Cumulative campaign spend or reservation: 355,465,178 microUSD; remaining $44.534822. The older unresolved reservation is unchanged.

## Interpretation

The confirmation did not reproduce perfect reliability: the candidate passed
3/4 new full selections while the control passed 4/4. In candidate pair 3,
the initial distance patch and its local Luna repair both failed compilation;
the whole-task fallback then failed the shellwords public regression. Pair 4
used a successful local repair. These outcomes remain in both the new-run and
six-pair totals.

Across all six line-range pairs, each arm passed 5/6 full selections. The
candidate cost and total route time are lower, but these six draws on two
known tasks do not establish reliability equivalence. The configuration stays
opt-in. A separate one-case diagnostic can test stronger localized repair;
it cannot retroactively repair this confirmation's score. The raw runner and
receipts are private, so the published summaries are not a turnkey benchmark.
