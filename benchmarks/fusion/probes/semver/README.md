# Semver intersection regression probe

Run the probe against a checkout of `npm/node-semver` with its runtime dependencies available. It exercises the candidate through its exported package API. Node reports each example separately and exits with a failure if any example fails.

```sh
node benchmarks/fusion/probes/semver/intersection.cjs /path/to/node-semver
```

The first five tests cover the public empty-range issue and ordinary intersections. The remaining eight cover a concrete prerelease witness, option propagation and argument symmetry. At the original revision `aa516b50b32f5a144017d8fc1b9efe0540963c91`, two empty-range tests fail. At the upstream fix `940723d22bca824993627c45ac30dd3d2854b8cd`, the range containing `0.0.0-beta` fails to intersect itself. Run the package’s affected test suites separately. [Original issue](https://github.com/npm/node-semver/issues/521) · [Upstream fix](https://github.com/npm/node-semver/pull/538)

## Direct solves and repairs

In a follow-up development run, both models received the public issue, the eight reviewer assertions, the original affected test files, and three editable implementation files. Each request had a 6,144-token output allowance. The repairs started from the same previously generated patch. Its original mixed-model generation cost an estimated 2,376 micro-USD. The updated upstream tests stayed outside the request.

| Model and input | New cost (micro-USD) | Cost including starting patch | Public checks | Original suites | Updated upstream suites |
| --- | ---: | ---: | --- | --- | --- |
| Mistral Small, original | 2,458 | 2,458 | 10/13 | 2/2 | — |
| Luna, saved patch | 3,522 | 5,898 | 13/13 | 2/2 | 1/2 |
| Luna, original | 2,931 | 2,931 | 12/13 | 2/2 | — |
| Mistral Small, saved patch | 1,984 | 4,360 | Edit rejected | — | — |

The four calls cost an estimated $0.010895 together. A dash means the candidate did not reach that stage. The only candidate admitted to the updated upstream suites failed the comparator suite. A blind source review also found that its comparator behavior could depend on argument order and that it missed intersections with an exact prerelease version. These checks cover one retrospective task with one draw per policy.
