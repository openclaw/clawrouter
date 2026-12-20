# Which evidence should the translator receive?

For Chinese→English finance reports, the strongest released condition for both Gemini 2.5 Flash and GPT-5.6 Sol gave the final translator source-ranked bilingual examples. The authors aligned the organizer's 15 seed reports into 1,129 shorter bilingual pairs. Their ranked condition fit roughly 320 of those pairs inside an 80,000-character example budget; Gemini's full-history control included all 1,129. The glossary-only workflows instead derived terminology from the same seed corpus. The LLM dictionary was prepared by the same model family that translated with it. These are archived CUNI-ÚFAL workflow outputs. The authors also document the statistical extractor and the absence of a GPT full-history run. [Authors’ experiment and prompts](https://github.com/ampapacek/wmt26-terminology-mt/blob/0f765b025e526dc3a26c345ccf4f536bb20bbf3b/README.track2.md) · [WMT26 paper](https://aclanthology.org/2026.wmt-main.120/)

| Evidence available to final translator | Gemini chrF2 | Gemini blank / majority Han | GPT chrF2 |
| --- | ---: | ---: | ---: |
| None | 73.797 | 0 / 0 | 77.933 |
| Ranked bilingual history | **77.337** | **0 / 0** | **79.206** |
| Full bilingual history | 58.450 | 5 / 5 | — |
| Model-extracted glossary | 59.074 | 11 / 0 | 77.680 |
| Statistically extracted glossary | 64.476 | 5 / 1 | — |
| Ranked history + model glossary | 64.009 | 7 / 1 | 79.006 |
| Ranked history + statistical glossary | 58.719 | 9 / 3 | — |

Scores average reference chrF2 over all 53 complete reports. Blank outputs score zero. Majority Han means over half the alphabetic characters are Han ideographs. That check measures one visible failure mode. It can miss short, partial and repetitive translations. Each model's no-evidence variants share exactly the same outputs. All four GPT conditions had no blank or majority-Han outputs.

**Ranked versus full history.** Gemini gained 18.887 chrF2 (95% paired document bootstrap +10.795 to +27.774). Ten full-history outputs were blank or majority Han. They account for 75.1% of the total paired score difference. On the 43 documents where both outputs passed those two checks, the difference was +5.803 (+1.216 to +11.815). This secondary comparison still contains incomplete outputs. The all-document result measures both delivery reliability and reference overlap. Against the unguided baseline, ranked examples gained +3.540 (+2.634 to +4.555) for Gemini and +1.273 (+0.879 to +1.681) for GPT.

**Terms retained.** Out of 6,930 annotated English target-form occurrences, Gemini ranked history realized 5,287, full history 4,227, and its model glossary 3,899. GPT ranked history realized 5,593 and its model glossary 5,405. Counts are capped by occurrences per form per report. Reference overlap and surface matching cannot establish human adequacy or prove that showing these particular selected examples caused every difference.

**Overlap depends on the unit being reused.** No test document contained an entire original seed report. Six contained at least one complete normalized source from the authors' finer alignment. Eleven distinct aligned sources appeared across 16 document–source pairs; five reports contained a match with at least 20 Han characters. Among the other 47 reports, ranked examples still beat no guidance by +2.964 for Gemini (+2.080 to +4.042) and +0.993 for GPT (+0.654 to +1.371). Ranked versus full Gemini was +21.498 (+12.468 to +31.499) there. These exclusions address exact normalized substrings; paraphrases and shorter intersecting spans can still overlap.

## Reproduce

Use the same Python and sacreBLEU setup as the [finance replay](FINANCE.md). From the repository root:

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/finance_evidence.py /path/to/cache --fetch
```

Omit `--fetch` to use existing data. The reader verifies Git blob IDs and sizes from the author and organizer releases and reuses identical cached files. The JSON includes paired document contrasts, per-condition counts and the overlap sensitivity cohorts. No provider calls or weights are needed. [Author predictions](https://github.com/ampapacek/wmt26-terminology-mt/tree/0f765b025e526dc3a26c345ccf4f536bb20bbf3b/submissions) · [Aligned seed data](https://github.com/ampapacek/wmt26-terminology-mt/tree/0f765b025e526dc3a26c345ccf4f536bb20bbf3b/dicts/aligned)
