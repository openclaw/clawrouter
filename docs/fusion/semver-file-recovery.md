# File-scoped fusion on a semver regression

The mixed model patch crashed on the first public example. Restoring one file from the original package made it pass the five public examples, both original test suites, and both updated upstream suites. A separate source review then identified a regression that all those checks missed. We rejected the patch.

The task was to fix comparisons between an empty range and a wildcard, while preserving valid prerelease intersections. All policies started from `aa516b50b32f5a144017d8fc1b9efe0540963c91`. The original package failed two public examples and both updated suites. The upstream fix passed the examples and suites. [Issue 521](https://github.com/npm/node-semver/issues/521) · [Upstream fix](https://github.com/npm/node-semver/pull/538)

## Four ways to assign two files

Each policy saw the issue, `classes/comparator.js`, `ranges/intersects.js`, and the original `classes/range.js` implementation. A joint request could edit both target files. Scoped workers ran concurrently and could each edit one file, with the other available for reading. Each policy had 4,096 total output tokens, split equally for a pair. Luna used medium reasoning effort. Mistral Small used its standard chat interface. Each policy ran once in the order shown.

| Policy | Calls | Estimated cost (micro-USD) | Uncached estimate (micro-USD) | Elapsed | Public examples | Original suites |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Mistral Small, joint | 1 | 1,809 | 1,809 | 6.4 s | 3/5 | 2/2 |
| Luna, joint | 1 | 2,166 | 1,972 | 18.6 s | 5/5 | 0/2 |
| Luna / Luna, scoped | 2 | 3,938 | 3,560 | 16.1 s | Both replies truncated | No candidate |
| Luna / Mistral Small, scoped | 2 | 2,376 | 3,066 | 15.0 s | First call threw | No suite result |

Elapsed time includes local verification when a candidate was available. Costs use recorded token usage and the pinned gateway tariff. The uncached estimate prices ordinary input tokens without cache reads or writes. All six calls together cost an estimated **$0.010289**.

Solo Luna broke the error contract for a missing comparator. The mixed pair's wrapper called an undefined `parseOptions`. Its comparator worker received the same request bytes as the comparator worker in the Luna pair. One completion truncated and the other yielded a patch. A single draw cannot establish a model-pair effect.

## Recovery without further inference

The first application file in the exception identified the wrapper. We retained the comparator edit and tried two wrapper sources. The first came from the original package. The second came from the cheapest completed solo policy whose wrapper suite passed. Both yielded exactly the same two source files. We verified that artifact once against the visible tests, recorded the selection, then ran the updated upstream suites.

The initial mixed pair cost 2,376 micro-USD. The mixed and Mistral joint calls together cost 4,185 micro-USD. These are the costs of the contributing calls. Selecting a donor from the completed experiment had access to all six calls. The surviving edit came entirely from Luna.

## A regression the upstream tests missed

A reviewer examined the patch and original code without policy labels or scores. We turned the reported defects and their controls into eight additional assertions. In one isolated run per version, the parent passed 8/8, the upstream fix passed 7/8, and the recovered patch passed 4/8. The simplest counterexample uses only public string inputs.

```js
const r = '>=0.0.0-alpha <0.0.0'
semver.satisfies('0.0.0-beta', r) // true in all three versions
semver.intersects(r, r)           // parent: true, upstream and recovered: false
```

The recovered patch also lost explicit prerelease options for preconstructed comparator inputs in both argument orders. Comparators constructed with different options could disagree when their order was reversed. The upstream fix passed those three checks.

This was a retrospective development task from a public repository. The updated upstream tests were withheld from the workers. The eight reviewer assertions were added after the repair. These results support keeping source review and testing a concrete witness for an intersection. They provide no basis for changing the default router.

The [prerelease subset benchmark](../../benchmarks/fusion/fixtures/semver-subset/README.md) compares original-source and draft-based repair on a separate one-file task and includes an offline replay.
