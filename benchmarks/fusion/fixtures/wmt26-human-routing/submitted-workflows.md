# How do finished translation workflows compare with a single frontier model?

On 100 English→Ligurian and English→Ladin segments where the same editor graded both translations together, **Grammatist gained 23.00 human-quality points over solo GPT 5.5**. In a follow-up against the stronger language-direction route, it gained **16.19 points** on 179 jointly graded segments from 39 documents. Its workflow uses an Italian pivot, dictionaries and grammatical guidance. The authors’ paper identifies GPT-5.4 as the WMT generator, while the team registration lists GPT-5.5. The archive establishes which submitted text the editor saw, but cannot resolve which snapshot generated it. [System paper](https://aclanthology.org/2026.wmt-main.65/) · [Participant registration and baseline configurations](https://github.com/wmt-conference/wmt26-general-mt/blob/63aa5d24311a7e7e3e8173528f3771c7e8b4be78/wmt26_participants.jsonl)

The primary cross-model comparison tested UvA-MT’s sequential refinement and pairwise judging against the organizer's solo GPT 5.5 submission. On 1,016 jointly graded segments its human score was 73.58 versus 73.76. The authors describe using GPT and Gemini models. MakotoAI registered a pool including Claude Opus 4.6 and GPT-5.5 and routes by language pair. The submission record does not establish that both providers collaborated on any particular translation. [UvA-MT system paper](https://arxiv.org/abs/2610.27852) · [System registrations](https://github.com/wmt-conference/wmt26-general-mt/blob/63aa5d24311a7e7e3e8173528f3771c7e8b4be78/wmt26_participants.jsonl)

| Workflow / comparator | Joint-screen segments / all shared segments | Documents / directions on joint screens | Human cESA difference (95% interval) | Mean major spans, workflow / comparator | Better / worse / tied |
| --- | ---: | ---: | ---: | ---: | ---: |
| UvA-MT / GPT 5.5 | 1,016 / 6,194 | 167 / 21 | −0.18 (−2.04 to +1.74) | .692 / .659 | 319 / 337 / 360 |
| Grammatist / GPT 5.5 | 100 / 588 | 24 / 2 | **+23.00 (+13.02 to +32.82)** | 1.350 / 3.190 | 67 / 13 / 20 |
| MakotoAI / direction route | 683 / 5,483 | 112 / 22 | −4.62 (−7.17 to −1.90) | 1.024 / .781 | 157 / 280 / 246 |
| Wayfinder / direction route | 1,276 / 6,524 | 154 / 23 | −0.69 (−2.08 to +1.48) | .524 / .482 | 367 / 452 / 457 |
| SCIR-TG-MT / DeepSeek V4 Pro | 183 / 1,855 | 45 / 9 | +4.55 (−2.98 to +14.88) | .516 / .631 | 69 / 53 / 61 |

Requiring the two systems on the same grading screen preserves direct comparison and reduces coverage. The five rows use different segments. Their means cannot establish a ranking across all workflows. On all 588 shared GPT/Grammatist items, allowing separate grading screens gives +25.93 points. On all 6,194 UvA-MT/GPT items the difference is +0.06. The replay prints the same sensitivity comparison for every row.

## What changes against the existing router?

The direction table chooses GPT 5.5 for English→Ligurian and Gemini 3.1 Pro for English→Ladin. We added this comparison after seeing the five contrasts above. On the 179 comparable segments, Grammatist scored 55.34 versus 39.15 for the direction route (95% interval for the difference +8.65 to +24.71). Human reviewers preferred its output on 114 segments by cESA, gave it a lower score on 34, and tied 31. Both directions had a positive quality difference.

| Direction | Comparator | Segments | Human score difference | Major spans, workflow / comparator |
| --- | --- | ---: | ---: | ---: |
| English→Ligurian | GPT 5.5 | 71 | +23.87 | 1.52 / 4.24 |
| English→Ladin | Gemini 3.1 Pro | 108 | +11.13 | 1.60 / 2.29 |

The separate Ladin comparison against GPT 5.5 gained 20.86 quality points on 29 segments, but major spans **increased** from .62 to .93. A rollout would need to track both outcomes. The paper's own same-backend GPT-5.4 comparison reports chrF gains on three development benchmarks. Its full system also changes prompting, evidence access and chunk handling. Neither comparison isolates dictionaries as the sole cause. The authors report roughly 44 seconds per speech document and 241 seconds per English→Ligurian news document. Their public repository currently contains a landing page. There are no runnable upstream weights, workflow or dictionaries in that revision. [Paper, Tables 2–3](https://aclanthology.org/2026.wmt-main.65.pdf) · [Pinned upstream repository](https://github.com/ConseggioLigure/grammatist/tree/7512fbd0bb3d5eb9e9ae996a61ef846dc714983e)

## Reproduce the comparison

Run with the [pinned release and upstream builder](README.md#reproduce-the-human-evaluation) from this directory.

```sh
python3 submitted_workflows.py annotations.json 07-build_synthetic_references.py
python3 -m unittest test_submitted_workflows
```

The replay uses the established source-document split and release-wide organizer reliability filter. Each segment must have the exact displayed output strings. For joint screens, average repeated reviews by each person before weighting people equally. Compare policies per segment and resample whole source documents 2,500 times across directions. Distinct editor identities are used only within each paired item. The broader cohort uses the organizers' aggregate grades for both displayed translations. No live request, model judge or newly acquired human grade is involved. The archive cannot measure equal-budget retries or attribute token spend to individual stages.
