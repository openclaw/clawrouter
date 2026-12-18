# Combining two incomplete frontier patches

Astra's original truncate function forwarded parsing options. Sol's later revision handled all four prerelease truncation levels. Each had a defect the other source could help repair. This experiment asks whether a mechanical edit from one source can repair the other, and how that compares with giving a fresh writer the same public examples. The feature is historical [npm/node-semver #855](https://github.com/npm/node-semver/pull/855).

| Candidate | Original / 192 | First / 336 | Second / 336 | Options / 420 | Fresh options / 420 | Model cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original Sol | 160 | 240 | 256 | 296 | 296 | $0.010806 |
| Original Astra | 160 | 240 | 256 | 356 | 356 | $0.047944 |
| Sol revised with precise prerelease wording | 192 | 336 | 336 | 336 | 336 | $0.020130 |
| Same-model donor, retained revised Sol | 192 | 336 | 336 | 336 | 336 | $0.020130 |
| Astra donor into revised Sol | 192 | 336 | 336 | 420 | 420 | $0.068074 |
| Revised Sol donor into Astra, retained Astra | 160 | 240 | 256 | 356 | 356 | $0.068074 |
| Fresh Sol with the three selection examples | 192 | 336 | 336 | 420 | 420 | $0.010014 |
| Fresh Astra with the three selection examples | 192 | 336 | 336 | 420 | 420 | $0.046004 |

The successful combination took two adjacent donor lines that forward the optional parser argument. It recovered 84 matches on each option panel relative to the revised Sol incumbent, with all previous matches preserved. The upstream increment and truncate suites passed. The combination used three public candidate evaluations and zero further inference once both sources existed. Its full generation cost includes the original Sol draft, its revision, and the original Astra draft. The same-model control reuses its original draft as the donor. The two new one-shot controls cost $0.056018 in total.

## Public selection

We registered the algorithm and fresh inputs after finding the complementary defects. The combiner tried the incumbent, the whole donor, then up to eight candidates that each take one contiguous run of changed lines from the donor. It tried runs in source order. Each candidate used the incumbent's root export. The first candidate passing the public example, original increment suite and three checks twice won. When none passed it kept the incumbent.

The three checks were a prerelease truncation preserving its numeric components, an accepted loose input with parsing enabled, and rejection of that same input with parsing omitted. Both new solo writers received those exact examples, the original visible example, the more precise public prerelease wording and the same original file context. They had no prior draft. Each used medium effort and a 4,096-token output limit. The comparison charges actual model inputs and outputs. Local candidate executions add wall time.

We chose the task, examples and donor roles after observing earlier scores. Only the last 420-case panel was fresh to the composition experiment. It is another set of inputs for the same feature. Both one-shot controls tied the best combination for a lower full cost. This result demonstrates reuse of already-paid patches on one issue. It cannot establish that requesting extra drafts is a cheaper default.

## Replay

Use the [primary setup](../README.md) with Node 24. The command runs all three studies against the pinned trees in one offline invocation.

```sh
node replay.mjs "$exports" "$TAP_NODE_MODULES" --compose
```
