# Go pagination recovery smoke test

Two saved patches passed the original bug tests and existing package tests. The strong-only patch cost $0.025332; the cascade's first cheap-model patch cost $0.002348. A separate cheap-only draw timed out. The interrupted comparison does **not** establish a Fusion gain: the cascade never used its strong fallback, and the cheap-only policy did not finish its allowed retries.

| Policy | Calls made | Model cost USD | Original bug tests | Existing package tests |
| --- | ---: | ---: | --- | --- |
| Strong → strong → strong | 1 | 0.025332 | 9/9 pass | 305/305 pass |
| Cheap → cheap → strong | 1 | 0.002348 | 9/9 pass | 305/305 pass |
| Cheap → cheap → cheap | 1 | 0.002851 | Public test timed out | Not run |

The strong model was `openai/gpt-6.1-terra`; the cheap model was `openai/gpt-6-luna`. Both used low reasoning and an 8,192 output-token limit. Policies had a three-call ceiling and stopped at a public pass. The cascade's successful cheap draw cost 90.73% less than the strong draw. This is a per-candidate observation, not a completed policy or latency comparison.

## Qualification and interruption

The task repairs [oversized REST pagination batches](https://github.com/openclaw/gitcrawl/commit/f4619fd824b201e8df4c70ee11af8130229214fb). A pre-inference exposure check found no earlier model request bound to its source revisions or task identity. Its three original test functions were split before inference: oversized-page recovery and unrelated-error controls were public; stopping at one record was withheld. No acceptance tests were generated.

The reference passed and the broken parent failed on public, withheld and full partitions. Those partitions produced 8, 1 and 9 native test entries, including parent test functions, with no skips. The fixture reused verified local dependencies and the existing compiler and sandbox; it required no downloads or new compute allocation.

The original run called strong, cascade, then cheap. The first two candidates passed public tests. The cheap-only candidate compiled but hit Go's 30-second test timeout during pagination recovery. Its incomplete terminal test list caused the runner to abort before deferred full grading. All three model responses and charges were retained. The cheap-only policy's two remaining attempts were never called, so it cannot be assigned a completed-policy failure rate.

## Offline recovery

A separate frozen recovery checked the original protocol, failure, accounting audit and every paid-stage protocol, journal and state. It made no model calls and preserved the original failed run. Only the two saved public-passing candidates received full grading; the timed-out candidate remained rejected and was not replayed.

Both candidates passed all nine original bug-test entries. They also passed all 124 pre-existing package test functions, which produced 305 entries including subtests. The unchanged parent and reference passed the same 305 entries. There were no skips or public false accepts among the two accepted candidates. This confirms those saved artifacts against the tested contract; it does not turn the interrupted original run into a completed trial.

The private research runner now records this specific native timeout as an invalid candidate instead of aborting the comparison. Unknown execution errors and incomplete receipts still stop execution. That correction does not retroactively supply the missing cheap-only attempts.

## Accounting and limits

[Machine-readable evidence](fusion-pagination-recovery.json) includes all three usage records, frozen tariffs, per-call charges, qualification counts, offline grades and provenance hashes. New spend was **$0.030531**. Total campaign settlement is **$338.081038 of $400**, leaving **$61.918962**, with zero outstanding reservation. Prices are usage-based estimates from the frozen protocol, not provider invoices or current-price claims.

One successful cheap draw and one timed-out cheap draw show why verification matters; they do not establish an adaptive routing improvement. There is one historical task, one draw per policy, no completed cheap-only policy and no comparable end-to-end timing. Private prompts, completions and harness sources are omitted, so the public evidence supports arithmetic checks rather than independent end-to-end reproduction. Production defaults and deployments remain unchanged.
