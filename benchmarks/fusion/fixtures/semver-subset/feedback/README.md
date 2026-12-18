# Combining complementary prerelease repairs

Two inexpensive Luna calls repaired different parts of `ranges/subset.js`. Git merged them cleanly against their common parent. At **$0.002205** in contributing calls the combined source passed 83/83 upstream subset assertions, 51/51 original package files, and the 10,500 and 37,584 finite-set cases. Solo Sol reached the same scores for **$0.019964**. This was one public issue. Further tests below distinguish the patches.

## How the candidates were obtained

The first Luna call saw the reported caret regression and produced the upstream fix byte for byte. The follow-up asked each worker to preserve that example and fix a singleton prerelease the upstream patch still rejected. In four full-file calls, Mistral missed the singleton from both the parent and Luna inputs. Both medium-effort Luna calls truncated. A V8 coverage comparison between the two public examples selected lines 119–145 of the 249-line Luna source. Node 24 and Node 26 agreed on the window. With that window, Mistral produced a runtime error and medium-effort Luna again truncated. All three truncated calls reported 2,048 reasoning tokens, 2,048 total output tokens and zero edit text.

Four low-effort Luna calls used the same prompt and 2,048-token limit. Fresh Luna fixed the singleton and missed the caret. Luna working from Mistral’s draft did the same. Both low-effort calls starting from the earlier Luna source returned it unchanged. None of those ten follow-ups solved both examples directly. The [machine report](results.json) records the source, output, cost and outcome of each draw.

The two complementary patches were selected using the examples they passed. The selection rule for composing them was written after observing the individual scores. For each pair we ran `git merge-file -p left base right` once and verified the resulting bytes. No manual conflict resolution or model call contributed to either merge.

| Returned source | Contributing calls | Cost (USD) | Upstream subset | Original files | Finite sets¹ | Zero lower bounds² | Constrained literals² |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Upstream fix / initial Luna | 1 model call for Luna | 0.001304 | 83/83 | 50/51³ | 37,357/37,584 | 96/96 | 372/432 |
| Solo Sol | 1 | 0.019964 | 83/83 | 51/51 | 37,584/37,584 | 96/96 | 432/432 |
| Two Luna donors | 2 | 0.002205 | 83/83 | 51/51 | 37,584/37,584 | 96/96 | 372/432 |
| Luna and a Mistral → Luna donor | 3 | 0.002857 | 83/83 | 51/51 | 37,584/37,584 | 87/96 | 372/432 |

¹ The 37,584 comparisons were frozen before generating the ten follow-ups. Their left ranges comprise 16 literals, 120 distinct pairs and 560 distinct triples. Each is checked against 27 right ranges under both prerelease settings. The unchanged `satisfies` function determines membership. These cases share versions and ranges. The ten exploratory calls cost $0.009143. Including the seven calls in the [original comparison](../README.md), the experiment cost $0.034432 up to and including these merges. Path costs in the table count only the contributing calls at the observed tariff.

² These checks followed inspection of the two merged sources. Their only difference is a five-line block inherited from Mistral. That block asserts a broad range contains `>=1.2.3-0` by default. The version `1.2.3-0` belongs to the left range and is excluded by `*`. The cheaper merge avoids all nine false positives found in this check.

Both merges still say `1.2.3-rc.1 >=0.1.0` is contained in `*`. The exact left-hand version disproves this. The independent oracle for a literal with extra bounds first tests whether that literal satisfies the entire left range. If it does, it must also satisfy the right range. Sol passes all 432 such cases. The cost advantage above applies to the original repair and the plain finite sets.

A further matrix combines one or two constrained literals from different version cores. Under 13 right ranges and both prerelease settings, both merged patches pass 10,060/15,912. Sol passes 14,398/15,912. One of Sol’s failures has a valid stable literal in the first left branch and an empty second branch. A passing score on the earlier finite sets does not cover empty branches inside a union.

³ The original CLI test spawns multiple Node processes. With the exact reference and a 96-PID limit, three isolated runs each failed one top-level CLI test, and the kernel counted 1, 2 and 2 denied process creations. Three interleaved runs at 256 PIDs passed 5/5 and recorded zero denials. Both merges passed all 51 package files at both limits. The earlier first-pass results remain in the original report.

## Repairing a literal with an extra bound

We disclosed one exact counterexample, kept the two previous examples, and crossed Mistral Small and low-effort Luna with both the untouched parent and the two-Luna merge. Each model received the full file and the same 2,048-token limit. None of four additional calls passed all three examples. Mistral’s edit to the merged input failed to parse. The other three passed 51/51 original files at 256 PIDs and scored 372/432 on bounded literals and 10,060/15,912 on constrained unions.

These four calls cost $0.003674. The syntax error initially interrupted the benchmark because the verifier paired a runtime-failure label with a failed compilation. We recovered the paid reply offline with the corrected compilation label and dispatched only the two outstanding calls. The full 21-call experiment cost **$0.038106**. The replay checks the four saved drafts including the syntax failure.

## Offline replay

From the parent fixture directory, use Python 3.12+, Git and Node 24 or 26 with a local `npm/node-semver` checkout containing the pinned commits.

```sh
python3 replay.py --feedback /path/to/node-semver
```

The replay also supplies the original two line-edit responses to Fusion’s `runEditUnionWorkflow` entry point. With `tryUnionWithoutBase` and a budget of three verifications, both individual donors fail and the combined source passes the first two examples. Adding the third example makes the same workflow reject the union. Each run reads the archived responses locally.

The replay reconstructs the actual drafts, checks hashes and contributing costs, runs the merge, checks the coverage window, and reruns the functional probes. The native package-suite runs and kernel observations are archived measurements. The included patches carry the upstream [ISC license](../LICENSE).
