# Route one translation call using human ratings

On 3,323 held-out WMT26 translation segments, a table keyed by source and target language scored **80.72** on the organizers' human quality scale. The strongest fixed system, Gemini 3.1 Pro, scored **79.94**. The difference was **+0.78** points (95% paired document-bootstrap interval **+0.29 to +1.31**). The table chose GPT 5.5 on 233 segments and Gemini on the other 3,090. Each routed translation requires one system output. The comparison reuses the systems' submitted translations.

| Policy | Mean human score ↑ | Mean major-error spans ↓ | Major-error flag removed / introduced vs Gemini |
| --- | ---: | ---: | ---: |
| Gemini 3.1 Pro | 79.94 | 0.391 | 0 / 0 |
| GPT 5.5 | 77.82 | 0.387 | 283 / 376 |
| DeepSeek V4 Pro | 71.95 | 0.650 | 238 / 612 |
| GPT OSS 120B | 56.52 | 1.232 | 147 / 1,225 |
| Four-system exact plurality | 79.69 | 0.392 | 3 / 8 |
| Four-system character agreement | 78.12 | 0.423 | 226 / 313 |
| One-call direction table | **80.72** | **0.361** | **35 / 25** |
| Direction-gated four-system agreement | 80.56 | 0.363 | 42 / 35 |
| Best human-rated candidate for each item (oracle) | 88.03 | 0.243 | 320 / 52 |

The direction table takes the development mean human score for each worker in a language direction, with 30 additional segments at that worker's global development mean. The global winner is the fallback for an unknown direction. All policies use the same four historical systems. The consensus policy selects the candidate with highest mean symmetric character n-gram F1 to the other three. It preserves development rank on ties. The oracle uses the human labels and serves only as a ceiling.

The adaptive comparison enabled four-system agreement in a direction only if its development gain on potential switches exceeded one human-score point after adding 30 zero-gain observations. Only English → Estonian qualified. This used 3,770 candidate outputs and scored 0.16 points below the one-call table (paired 95% interval −0.30 to −0.04).

## Where the route changed

| Direction | Held-out segments | Selected system | Score difference vs Gemini |
| --- | ---: | --- | ---: |
| English → German | 83 | GPT 5.5 | +9.76 |
| English → Ligurian | 72 | GPT 5.5 | +28.10 |
| Czech → German | 78 | GPT 5.5 | −2.98 |

The other 20 directions used Gemini. These are retrospective human ratings of the submitted systems, including their original serving settings. The study has no repeated frontier draws or comparable token bills. The route belongs to this translation workload and these versions.

Two secondary checks kept the table frozen. On 3,070 additional held-out segments with human scores for both routed systems but an incomplete four-system panel, the route scored **75.52** versus **73.52** for Gemini (interval for the difference **+0.69 to +3.10**). Mean major-error spans increased from **0.529 to 0.740**. Fewer segments acquired a major-error flag than lost one, but the affected translations could contain multiple spans. On 609 segments from 194 documents absent from both complete-panel splits, the route scored **84.57**, Gemini **83.62**, and GPT **85.31**. That cohort covered only Czech → German and Czech → Ukrainian; its interval against Gemini was **−0.75 to +2.73**. The secondary cohorts share 381 segments. Keep the mean human score and severe errors as separate acceptance criteria.

[Compare language direction with the source medium](source-medium.md) tests whether distinguishing text, images and audiovisual material improves the first model choice.

## Query the fitted policy

From the repository root, use the existing domain router to look up a direction before generation.

```sh
node scripts/fusion-domain-router.mjs route benchmarks/fusion/fixtures/wmt26-human-routing/policy.json eng_Latn---deu_Latn
```

This prints the organizer's system label, `"GPT 5.5"`. A caller choosing to use the table must bind the labels to its provider model IDs. The fixture does not install a gateway default.

[Compare finished frontier translation workflows](submitted-workflows.md) evaluates submitted outputs against solo models on the same human grading screens.

## Reproduce the human evaluation

Download the final `annotations.json` asset and the pinned `07-build_synthetic_references.py` program. The replay checks both SHA-256 digests, then uses the organizers' content, reset, displayed-candidate and annotator-reliability filters. The organizers determine annotator reliability across the whole archive before our document split. Our inference applies to that filtered archive. The replay averages repeated human observations of the same displayed translation. The organizer calls its translation submission “DeepSeek V4 Pro with-reasoning” and labels it “DeepSeek V4 Pro” on the human screens. [Final annotation release](https://github.com/wmt-conference/wmt26-general-mt/releases/tag/humeval) · [Pinned organizer program](https://github.com/wmt-conference/wmt26-general-mt/blob/63aa5d24311a7e7e3e8173528f3771c7e8b4be78/humeval/07-build_synthetic_references.py)

Using Python 3.13 with NumPy and sacreBLEU installed, run from this directory:

```sh
python3 replay.py /path/to/annotations.json /path/to/07-build_synthetic_references.py
python3 -m unittest test_replay
```

Of 12,504 segments with at least one of the four systems rated, 5,244 had all four. A stable hash places the whole domain/document identifier, across all its segments and directions, into one split. There were 1,921 development segments and 3,323 held-out segments across 276 held-out document identifiers and 23 language directions. The replay verifies the fitted table against the bundled policy. It needs no model calls, source prompts or human ratings at route time.

[Select a system after reviewing the opening](reviewed-prefix.md) compares human and frontier-model feedback with this direction table on later segments.

[Restrict which models can supply a translation](witness-translations.md) measures human quality and when an evidence-only model call can be skipped.

[Conditional challenger review](bounded-review.md) reproduces a two-reviewer decision while measuring how many challenger translations and independent ratings it can skip.

[Check a second translator's numbers](number-checks.md) compares source-backed edits with independent human scores and measures where a better peer response was actually available.
