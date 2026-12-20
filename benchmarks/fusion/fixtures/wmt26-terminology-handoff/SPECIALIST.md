# A 70B Basque reviser against strong single-model workflows

STaR-MT used Qwen3.5-27B to translate, then Latxa-70B to revise the Basque text. On 997 general FLORES+ development sentences, the authors report mean sentence chrF++ of 44.22 before revision and 45.64 afterward. For deployment, a separate question is whether that finished workflow beats the translator already in use on domain documents. [STaR-MT, section 3 and Table 1](https://aclanthology.org/2026.wmt-main.118/)

We paired official Spanish-to-Basque WMT26 Track 2 translations on the machine-tool and railways domains. The primary comparison excludes paragraphs without references, organizer-flagged sample overlap, and paragraphs that contain a complete supplied example source or example paragraph from either domain. Matching normalizes Unicode and whitespace, ignores case and uses word boundaries. Within each document, the score is reference chrF2 over the retained paragraphs. We average over documents and bootstrap paired document differences 2,500 times. All six submission arrays had the organizer's paragraph boundaries on every document.

| Released workflow | Document-macro chrF2 on fresh paragraphs |
| --- | ---: |
| GPT-5.6 Sol with approved translation history | 79.541 |
| GPT-5.6 Sol unguided | 77.630 |
| Claude Opus sample-conditioned workflow | 76.070 |
| Qwen3.5-27B and Latxa-70B with sample access | 65.812 |
| Qwen3.5-27B and Latxa-70B without samples | 65.327 |

The primary set contained 3,290 fresh paragraphs in 63 documents. The specialist workflow with samples scored below GPT history on all 63. Its paired difference was −13.73 chrF2 (95% interval −15.10 to −12.31). Its difference against its own no-sample workflow was +0.48 (−0.12 to +1.12). On nine entirely sample-free documents, the specialist difference against GPT history was −14.66 (−18.27 to −11.24). Among 59 documents with complete references, scoring the entire text including sample overlaps gave 66.46 for the specialist and 81.55 for GPT history. Four partially referenced documents still contributed their eligible paragraphs to the primary result.

All blanks stayed in the evaluation. The original sample-conditioned Claude release included 66 empty predictions on nonempty machine-tool paragraphs. The unguided STaR release included one on railways. Neither GPT history nor sample-conditioned STaR had any. The organizer published the completed STaR workflows. We lack the intermediate Qwen drafts for a paired estimate of revision's contribution on this corpus. The outcome supports the grounded GPT baseline on these two domains. [Pinned organizer outputs](https://github.com/wmt-conference/wmt26-terminology/tree/9dbe22c28a9d1f4b4959735edcc5feabfa80829a/data/submissions/star-mt/track2) · [GPT workflow](https://aclanthology.org/2026.wmt-main.120/)

## Reproduce

Use Python 3.10 or later with `sacrebleu==2.5.1`. From the repository root, run

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/specialist.py /path/to/cache --fetch
```

The reader retrieves missing pinned inputs and reuses verified byte-identical releases. Omit `--fetch` for an offline replay. The output includes per-domain reference coverage, blank predictions, macro scores and paired intervals. No model generation is needed.
