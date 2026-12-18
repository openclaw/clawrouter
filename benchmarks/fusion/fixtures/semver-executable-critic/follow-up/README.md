# Can a failing example repair a frontier model's draft?

Astra and Sol missed the same truncation rule in the [two-task primary study](../README.md). These follow-ups reuse its artifacts. Each model call ran once. Scores compare raw program outputs with the historical upstream implementation. Cases within an issue are correlated.

## Holding the writer's brief fixed

A blind Astra test author saw the more precise public requirement that all four prerelease truncation modes remove only build metadata. It proposed three qualified tests. On the saved Sol patch, two passed and one failed. We gave Sol **only one** of those tests, its expected answer, and the two actual observations, alongside its original brief and original patch. Each arm received two fresh revisions with the same token limit and opposite call order across the two blocks. We scored every revision regardless of whether its supplied test already passed.

| What Sol received | Original cases | First additional panel | Newly frozen panel | Upstream truncate suite |
| --- | ---: | ---: | ---: | --- |
| Original draft | 160/192 | 240/336 | 256/336 | Failed |
| First passing test, both revisions | 160/192 | 240/336 | 256/336 | Failed |
| First failing test, both revisions | 192/192 | 336/336 | 336/336 | Passed |

The failing case called the package export with a SemVer object and `premajor`. For `7.23.91-alpha.0+meta123`, the draft produced `7.0.0-alpha.0`. The example required `7.23.91-alpha.0`. Both repairs also recovered all 80 missed cases on the newly frozen panel, including strings outside the reviewer's input grammar. Neither lost a previously matching result. The passing control checked `major` through the string input path. The examples differ in operation and entry point as well as initial pass/fail status. This is a post-outcome mechanism check on one defect with two draws per arm.

The four new writer calls cost $0.029520 total. Charging the original Sol draft ($0.010806) and Astra test author ($0.039644) once per independent path gives $0.055722–$0.059646 for the failing-test repairs and $0.055991–$0.059961 for the passing-test controls. The donor and seed were physically generated once and shared.

## Does the writer need a reviewer?

On the same saved truncate draft, we compared the original brief with the more precise sentence from upstream documentation. The direct Sol revision received the clearer wording without reviewer feedback. Draft-visible reviewers could abstain. Blind test authors saw no draft and were explicitly asked to cover distinct behavior. This changes both visibility and instructions.

| Writer or reviewer path | Qualified tests failing on draft | Original | First additional | Full path cost |
| --- | ---: | ---: | ---: | ---: |
| Original brief, draft-visible Astra | 0 | 160/192 | 240/336 | $0.055210 |
| Original brief, blind Astra | 0 | 160/192 | 240/336 | $0.050050 |
| Precise brief, direct Sol revision | — | 192/192 | 336/336 | $0.020130 |
| Precise brief, draft-visible Astra then Sol | 3 | 192/192 | 336/336 | $0.066169 |
| Precise brief, blind Astra then Sol | 1 | 192/192 | 336/336 | $0.059164 |

The six new calls cost $0.152289. The first row reuses the primary review and retains the draft after an empty review. The precise wording was identified after observing the initial miss, so this comparison does not measure automatic requirements retrieval.

## Testing the same patches with package parsing options

The upstream implementation forwards an optional third argument to the package parser. The published two-argument feature description and the first three panels emphasized truncation levels. We froze a fourth panel before running it on the eleven saved truncate outputs. It crosses two entry points, seven levels, six input strings and five option forms. The 84 cases in the last column are the subset for which enabling loose parsing changes the upstream answer.

| Source | Default or strict / 252 | Loose / 168 | Option-sensitive / 84 |
| --- | ---: | ---: | ---: |
| Original Sol behavior, five outputs | 228 | 68 | 0 |
| Original Astra draft | 228 | 128 | 60 |
| Corrected Sol behavior, five outputs | 252 | 84 | 0 |

All five corrected outputs passed all three of the blind author's tests and still missed every option-sensitive case. The five share identical source. The eleven outputs represent three distinct source pairs. None matched the full compatibility panel. Matching the earlier panels and upstream focused suites established a repair for the prerelease defect. A claim of full API compatibility would have been wrong.

## Constructed release control

We combined the genuine upstream release implementation in the SemVer class with the original CLI. The library example passed and the seed matched 122/127 hidden cases. The CLI silently treated `release` as `patch` on stable versions. Each independent reviewer identified the missing help entry and the stable-version error. The added `cliNoBump` check admitted either the literal rejection or an unsuccessful CLI exit for this case. The hidden differential grading continued to compare the exact native result.

| Path from the constructed seed | Original cases | Increment suite | Cost |
| --- | ---: | --- | ---: |
| Direct Sol repair | 127/127 | Passed | $0.027319 |
| Sol reviewer then Sol repair | 127/127 | Passed | $0.038715 |
| Astra reviewer then Sol repair | 127/127 | Passed | $0.116510 |

The five calls cost $0.182544. Seed construction required no model call. The controlled omission and broadened public checker were chosen with knowledge of the integration boundary. This control counts as one constructed artifact on an existing issue.

## Replay

Prepare the four upstream Git archives and TAP dependency described in the [primary replay instructions](../README.md). Add `--follow-up` to that command.

```sh
node replay.mjs "$exports" "$TAP_NODE_MODULES" --follow-up
```

The replay checks the synthetic seed against both source trees, reconstructs every patch, reruns public observations and upstream suites, and recomputes each panel's per-case verdict digest, rescues and regressions. The fifteen additional physical calls cost $0.364353 at the recorded benchmark tariffs.

The [donor composition replay](../composition/README.md) tests whether a second model can supply the missing parsing behavior and compares the result with two freshly informed solo writers.
