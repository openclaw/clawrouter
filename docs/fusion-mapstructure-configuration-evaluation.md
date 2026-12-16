# Configuration coverage after the allocation trial

Two of the three cheap-only final artifacts from the [Mapstructure trial](fusion-mapstructure-evaluation.md) match the unchanged baseline across **2,048 fixed configuration cases**. The third differs in 72 cases. All three strong-first finals match. This strengthens the evidence for two measured cheap candidates; it does not qualify the workflow as a safe default.

The [fixture](fusion-mapstructure-configuration-test.go.txt) and [result summary](fusion-mapstructure-configuration-results.json) are published. Candidate sources, full snapshots and native receipts remain private, so these files are not a standalone reproduction package.

## What was compared

Eight input/output shapes cover flat structs, weak conversions, embedded and nested structs, remaining keys, struct-to-map decoding, map values, a string decode hook with custom name matching, and nil inputs into populated fields. Each shape runs across:

- All 64 combinations of `ErrorUnused`, `ErrorUnset`, `ZeroFields`, `WeaklyTypedInput`, `Squash` and `IgnoreUntaggedFields`.
- Default `mapstructure` tags and alternate `json` tags.
- Metadata disabled and enabled.

Every case captures the decoded result, errors, metadata, and input before and after decoding. Reflection preserves exported Go fields regardless of JSON tags, includes type labels, and distinguishes nil from empty collections. Error lists and metadata lists are sorted; their ordering is deliberately outside this comparison contract. The fixed fixtures have no cycles and use string-keyed maps.

Each case has a separate subtest and SHA-256 snapshot. The parser requires every expected case exactly once. The baseline ran twice and matched before any final artifact was graded. The eight native runs reused the existing Linux/arm64 image and Go 1.27.3 compiler. No new model calls or provider charges were incurred.

## Results

| Final artifact | Matching cases | Differing cases |
| --- | ---: | ---: |
| Luna→Luna, repetition 0 | 2,048 | 0 |
| Luna→Luna, repetition 1 | 2,048 | 0 |
| Luna→Luna, repetition 2 | 1,976 | 72 |
| Sol→Luna, each of three repetitions | 2,048 | 0 |

Every observed difference occurs with metadata disabled. The known `IgnoreUntaggedFields` regression is detected at case `0/32/0/0`. Differences span five input shapes. These are related configuration cases, not 72 independent bugs.

The two matching cheap finals retain their original held-out allocation counts of **173/1,293** and **213/1,613**, compared with **307/2,323** for the unchanged release. The configuration run did not remeasure allocations. Original target scores and generation costs remain unchanged.

## Verifier development and limits

The first implementation logged all cases under one test; the native diagnostic tail dropped most records. The coverage check rejected that baseline receipt, and no candidate was graded. Separate subtests fixed evidence retention without increasing global output limits.

The next version checked 1,024 cases with metadata always enabled. All six finals matched, but that setting bypassed the fast path containing the known regression. The final 2,048-case protocol adds metadata-off coverage and requires detection of the known failing case. This is explicitly post-hoc verifier development, not a fresh held-out success claim. Development used one rejected baseline run and eight metadata-enabled runs before the final eight-run comparison.

The reusable [baseline snapshot comparator](fusion-baseline-equivalence.md) agrees with the recorded final comparisons. Pair it with successful native execution and pinned fixture provenance before accepting a performance improvement. Validate both optimized and fallback paths, and test the verifier against a known counterexample.

The remaining limits are substantial: one source, a finite hand-written grid, no race detector or additional platforms, and no general proof of equivalence. The next prospective trial should freeze this stronger verifier before generating candidates. Keep the workflow opt-in.
