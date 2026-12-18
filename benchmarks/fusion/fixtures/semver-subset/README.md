# Recovering a failed prerelease-range repair

Two solo models passed all 83 upstream subset assertions. Four attempts to repair the same failed Mistral Small draft missed the disclosed regression. An independent membership check later distinguished the two solo patches. The task came from [npm/node-semver #867](https://github.com/npm/node-semver/pull/867).

## Results

Each model received the complete parent version of `ranges/subset.js`, the expected result for `subset('^10.2.0-beta.2', '^10.2.0-beta.1')`, and a 2,048-token completion limit. After the three solo calls, the first admitted small-model draft that failed the 83 assertions became the repair seed. Repairs saw verifier feedback and edited either that draft or the frozen original. The worker received no reference patch or held-out test results. Luna and Sol used medium reasoning effort.

| Model and input | Returned source | Subset assertions | Other caret checks | Original package files¹ | Exact-set checks² | Path cost (USD) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Mistral Small, solo | Mistral draft | 80/83 | 63/107 | 50/51 | 10,395/10,500 | 0.000729 |
| Luna, solo | Exact upstream fix | 83/83 | 107/107 | 50/51 | 10,395/10,500 | 0.001304 |
| Sol, solo | Sol patch | 83/83 | 107/107 | 51/51 | 10,500/10,500 | 0.019964 |
| Luna, original + feedback | Retained Mistral draft³ | 80/83 | 63/107 | 50/51 | 10,395/10,500 | 0.001792 |
| Mistral Small, draft + feedback | Mistral revision | 80/83 | 63/107 | 49/51 | 10,395/10,500 | 0.001381 |
| Mistral Small, original + feedback | Mistral restart | 82/83 | 63/107 | 50/51 | 10,395/10,500 | 0.001501 |
| Luna, draft + feedback | Exact upstream parent | 82/83 | 63/107 | 50/51 | 10,395/10,500 | 0.001534 |

¹ First run of the 51 original package files. The updated subset suite adds the disclosed regression to the parent's 82 assertions. The original parent passed 50/51 files and the reference fix passed 51/51 in calibration. The CLI file also failed on byte-identical control sources on some runs. In isolated retries, solo Luna passed 5/5 top-level CLI tests. The Mistral draft repair, Mistral original restart and Luna draft repair each passed 4/5. File-level failures for every arm are in [results.json](results.json).

² The exact-set and witness checks were designed after the candidates were sealed and a disagreement observed. All returned sources passed the frozen 27 stable checks, 10,800 bounded-interval comparisons and 72 wildcard observations. Those observations include repeated stable controls.

³ The original-source Luna response truncated. The CLI retained the failed seed. This row scores the returned source. Each repair path includes the seed's cost. The seven physical calls cost **$0.025289** in total, counting the shared draft once.

## What distinguishes the patches

An exact version is a subset of a range whenever that version satisfies the range. For a union of two exact versions, both must satisfy it. This gives a direct answer using the unchanged `satisfies` function. The probe checks 20 literals and their 190 distinct pairs against 25 right-hand ranges under both prerelease settings. For example, `1.0.0-beta.1` satisfies `^1.0.0-beta.1`. The upstream fix and solo Luna both report that the singleton is outside the range. They miss 36 singleton and 69 pair cases, all under default prerelease handling. Sol passes all 10,500.

The separate witness search checks 23 ranges in both positions and tests 36 version strings for each positive containment claim. Seven claims from the Mistral seed and seven from its draft-based Mistral repair have concrete counterexamples. For example, both say that `^1.0.0-beta.1` is contained in `*` by default, even though `1.0.0-beta.1` belongs only to the left range. A search with zero witnesses leaves general containment unproved.

This is one historical issue and one generation per condition. The 10,500 checks share versions and ranges. This run supports a stronger solo baseline when evaluating fusion. It found no gain from the four repair calls.

## Replay offline

Use Python 3.12 or later, Node, Git and a local clone of `npm/node-semver` containing both commits in [results.json](results.json). From this directory run:

```sh
python3 replay.py /path/to/node-semver
```

The replay uses a temporary copy of the pinned parent, reconstructs all six distinct sources, verifies their SHA-256 hashes and reruns the caret, stable, interval, wildcard, finite-set and witness checks. The updated and original package-suite scores in the table are recorded Node 24 Linux results. To score an additional trusted checkout with the same functional probes, run `node probe.cjs /path/to/node-semver`. The patches are distributed under the upstream [ISC license](LICENSE).

The [counterexample follow-up](feedback/README.md) reconstructs two complementary patches, their three-way merges and the cases that still fail.
