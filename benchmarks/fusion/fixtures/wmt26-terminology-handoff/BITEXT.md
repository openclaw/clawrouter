# Bilingual examples before and after frontier translation

We compared the released WMT26 Spanish→Basque machine-tool and railway translations from CUNI-ÚFAL's GPT-5.6 Sol dictionary-extraction workflow and Amazon's Claude Opus 4.8 agentic workflow. Both teams submitted a condition with access to public bilingual examples and a condition without that guidance. These are the teams' actual generations. Each workflow controls how it turns the examples into instructions or terminology. [CUNI-ÚFAL system](https://aclanthology.org/2026.wmt-main.120/) · [Amazon TARL system](https://aclanthology.org/2026.wmt-main.119/) · [Organizer data](https://github.com/wmt-conference/wmt26-terminology)

## Using the examples to guide generation

The evaluation compares original submissions on identical fresh paragraphs, combining their references per document and weighting each document equally. We excluded any paragraph with a segment the organizers flag as seen, or containing an entire public source example from either domain at a word boundary after NFC and whitespace normalization. Scores are reference chrF2. The intervals use 2,500 paired document bootstrap samples.

| Fresh evaluation text | Documents | Paragraphs | GPT without → with examples | Paired difference (95% interval) | Claude without → with examples | Paired difference (95% interval) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Machine-tool | 35 | 2,010 | 78.632 → 79.028 | +0.395 [−0.291, +1.117] | 75.943 → 76.244 | +0.302 [−1.596, +1.759] |
| Railways | 28 | 1,303 | 76.566 → 77.691 | +1.125 [+0.074, +2.043] | 76.641 → 76.123 | −0.518 [−1.674, +0.558] |
| Both domains | 63 | 3,313 | 77.714 → 78.433 | +0.720 [+0.118, +1.303] | 76.253 → 76.190 | −0.063 [−1.261, +0.923] |
| Wholly sample-free documents | 11 | 123 | 77.807 → 77.644 | −0.163 [−2.029, +1.466] | 77.152 → 75.754 | −1.399 [−3.703, +0.168] |

The machine-tool sample-conditioned Claude submission contains 66 blank translations for nonempty source paragraphs. We kept every original prediction. The two no-example submissions have complete translations. Release files give document outputs, with no matched request token, latency or spend records.

## Using a known translation to choose a finished output

On 23 documents a complete source paragraph matched a public example with one unambiguous target. We compared both model outputs against the known target with sentence chrF2, averaging one vote per distinct source paragraph in each document. Ties and documents with no such example use GPT. This choice was sealed before evaluation. It costs an additional full workflow output on every compared document.

On the no-example submissions, five decisions selected Claude. Across all 63 documents the chosen outputs scored 77.742 versus 77.714 for fixed GPT, a difference of +0.028 [−0.224, +0.282]. Rotating the same decisions one place across eligible documents within each domain scored 77.546. On sample-conditioned submissions the selector scored 78.311 versus 78.433 for fixed GPT, a difference of −0.122 [−0.285, −0.018]. Choosing between finished translations using these few known answers did not establish an overall improvement.

## Which terms can the caller put in the prompt?

The opt-in request builder retrieves up to two approved translation examples using source-side BM25. The pool contained 80 machine-tool and 81 railway examples. We froze retrieval over public source paragraphs before loading the evaluation annotations. For each annotated occurrence we checked whether any selected example translation contains that exact inflected Basque form at a word boundary. Repeated annotations each count once. The matched control rotates each selected example by half its domain pool. As a sensitivity analysis, the uniform control computes the exact expected count for sampling the same number of domain examples without replacement.

| Domain | Annotated occurrences | Available with retrieval | Available with rotation | Expected with uniform sampling |
| --- | ---: | ---: | ---: | ---: |
| Machine-tool | 988 | 251 | 41 | 18.86 |
| Railways | 2,183 | 566 | 152 | 148.83 |
| Both domains | 3,171 | 817 (25.8%) | 193 (6.1%) | 167.69 (5.3%) |

At least one example was retrieved for 2,927 of 3,313 fresh paragraphs. The two arms supplied 5,689 examples each. This measures availability in the prompt. The teams generated their translations with their own workflows. Translation quality for the request builder's specific two-example prompt still needs a paired generation test. Source overlap for selecting translation examples was previously evaluated by [Agrawal et al.](https://aclanthology.org/2023.findings-acl.564/)

## Reproduce

Use Python 3.10 or later with `sacrebleu==2.5.1` and Node 22 or later. Point the command to a persistent cache. Fetch verifies every input against a pinned Git blob and byte count, and reuses existing files.

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/bitext.py /path/to/release-cache --fetch
```

The selection SHA-256 is `70638465c9b9567c73543281e6df6cf0df3530092678b30a4a7732ba7aa5b9bb`. The retrieval SHA-256 is `2414a9babaf03a3a3cd666c931445da42e8a74d5ebec84ad31162fb708a03ec0`. The report includes per-domain scores, rotated and domain-transfer decisions, fresh-document sensitivity, term occurrences and intervals.
