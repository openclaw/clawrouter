# Semver fusion comparison

Sol repaired a saved small-model patch and passed both updated upstream suites. A fresh Sol solve passed one. The repair cost $0.071560 including its input patch, compared with $0.052516 for the fresh solve. Independent source review and three follow-up API examples found regressions in both artifacts. Neither qualified for use.

All patches in this directory apply directly to `npm/node-semver` at `aa516b50b32f5a144017d8fc1b9efe0540963c91`. The saved input is the comparator edit retained after rolling back the mixed patch's crashing wrapper. Each patch can be applied to a fresh copy of the parent. [Initial experiment](../../../../docs/fusion/semver-file-recovery.md) · [Original issue](https://github.com/npm/node-semver/issues/521) · [Upstream tests and fix](https://github.com/npm/node-semver/pull/538)

## Direct solves and repairs

Each model could edit the comparator, range class and public intersection wrapper. Each call received the public issue, eight additional witness assertions, the original affected test files, and 6,144 output tokens. The direct and repair requests for the same model differed in starting source. Repairs include the 2,376 micro-USD cost of the saved input. We selected candidates on five issue examples, eight witness assertions and two original suites before running the updated upstream suites.

| Policy | New cost (micro-USD) | Including starting patch | Public checks | Original suites | Updated suites |
| --- | ---: | ---: | --- | --- | --- |
| Mistral Small, direct | 2,458 | 2,458 | 10/13 | 2/2 | — |
| Luna, repair | 3,522 | 5,898 | 13/13 | 2/2 | 1/2 |
| Luna, direct | 2,931 | 2,931 | 12/13 | 2/2 | — |
| Mistral Small, repair | 1,984 | 4,360 | Edit rejected | — | — |
| Sol, direct | 52,516 | 52,516 | 13/13 | 2/2 | 1/2 |
| Sol, repair | 69,184 | 71,560 | 13/13 | 2/2 | 2/2 |

A dash means the candidate did not reach that stage. The Sol pair cost $0.121700 in new model usage. Costs are client estimates from returned usage and a pinned gateway tariff. Each policy ran once.

A separate comparison tried all eight ways of taking each of three files from the Luna repair or the direct Sol answer. Four distinct artifacts resulted, and three passed visible verification. A rule frozen before composition selected the artifact with the fewest inserted and deleted lines against the parent, using changed-file count and then artifact digest as tiebreakers. It selected the Luna repair. The two generating paths together cost 58,414 micro-USD. Composition made zero new model calls and produced no improvement over that endpoint.

## Broader behavioral check

A second grader used the parent's version-membership results as its reference. For each of nine concrete versions, intersecting its exact range with another range must agree with membership, in either argument order. For two non-singleton ranges, a version admitted by both proves an intersection. The grader leaves a pair unscored when it finds no such witness. Both prerelease modes are included. The corpus and scoring rules were fixed before inspecting Sol’s outputs. They yielded 630 exact-version checks and 143 witnessed range-pair checks.

| Source | Failures out of 773 | Parent failures fixed | New failures |
| --- | ---: | ---: | ---: |
| Parent | 80 | 0 | 0 |
| Upstream fix | 33 | 56 | 9 |
| Saved input | 33 | 56 | 9 |
| Luna repair | 24 | 56 | 0 |
| Sol direct | 6 | 74 | 0 |
| Sol repair | 6 | 74 | 0 |

Version membership itself matched the parent for all 396 version, range and option combinations on every artifact. The 773 intersection checks leave room for other defects. For example, the default wildcard excludes `1.0.0-alpha`, the only possible member of `1.0.0-alpha <2.0.0`. Both Sol patches returned `true` for `intersects('*', '1.0.0-alpha <2.0.0')` and `false` with the arguments reversed. The parent returned `false` in both orders. Both patches also rejected the intersection of `new Range('<0.0.0', {includePrerelease:true})` with a similarly constructed wildcard when calling the instance method without an options argument. Both objects accepted the concrete witness `0.0.0-alpha`.

To reproduce the matrix, supply separate original and candidate checkouts with semver’s runtime dependencies available. Apply one of the included patches to the candidate before taking its snapshot. The example assumes the current working directory is this fixture directory. The two snapshot commands run each checkout in its own Node process.

```sh
node matrix.cjs snapshot /path/to/original > original.json
node matrix.cjs snapshot /path/to/candidate > candidate.json
node matrix.cjs compare original.json candidate.json
```

## Fixed-budget parallel workers

A separate pilot used the original issue and two editable files. Luna worked on the comparator and Mistral Small on the wrapper. In four two-policy blocks, ordering alternated between equal-first and split-first. The job allowed 4,096 total output tokens per arm. The requests for each role were identical after removing the output-limit field.

| Comparator / wrapper cap | Calls | Comparator truncations | Artifacts tested | Qualified fixes | Cost (micro-USD) | Output tokens used |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2,048 / 2,048 | 8 | 2/4 | 2/4 | 0/4 | 8,591 | 7,135 |
| 3,072 / 1,024 | 8 | 1/4 | 3/4 | 0/4 | 10,047 | 10,019 |

The split admitted one more artifact and cost 1,456 micro-USD more across four runs. None passed visible verification. Four blocks on a retrospective task leave the quality effect unresolved. Changing the distribution remains an explicit job setting. [Worker token caps](https://github.com/openclaw/clawrouter/pull/2063)
