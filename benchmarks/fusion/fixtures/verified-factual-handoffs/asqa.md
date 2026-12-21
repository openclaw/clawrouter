# Can a peer repair grounded answers to ambiguous questions?

Use 41 questions from the public ASQA development set with 90 Wikipedia passages. A request combines one ambiguous question and two to five documents. Ask for one short copied answer per document. The researcher-selected passages give both workers the same evidence. This tests combining responses after retrieval. The benchmark's separate clarified questions and reference aliases stay hidden until scoring. [ASQA](https://arxiv.org/abs/2204.06092) · [Official data format](https://github.com/google-research/language/tree/master/language/asqa)

Freeze the packet filter, source ordering, answer contract and policies before inference. Select entertainment and sports question keywords and passages 50–2,200 characters long with a Wikipedia title and a nonempty annotation. Require two to five surviving passages, all distinct inside the request. Give each source an opaque local ID in hash order. Compute per-source accuracy by full normalized annotated alias match. A response must also be a contiguous span in its own passage. Keep all unfilled slots in the denominator. Report correct sources, incorrect grounded spans, missing answers, whole packets correct, requests and actual server token counts.

Primary test: Qwen3-Coder-Next (79.7B) leads and Llama 3.3 (70.6B) independently reads the same packet only if the lead left a slot without a valid grounded span. Preserve every valid lead answer. Fill gaps with valid peer spans for the same document. Compare the reverse direction and each fixed model. For a separate conflict experiment acquire both drafts on every packet. On disagreements between distinct valid grounded spans, show the conflicting source documents and both anonymous candidates to Llama; alternate which model appears first across conflicts. Compare an equal-call Llama reread of exactly those documents without candidates. Both use the same span contract and fall back to the lead if the new answer is invalid. A good outcome must improve against the stronger fixed model and pay for the extra calls.

Use schema-constrained JSON for every model call. The clarification reader and the reader shown candidates share an explicit reread instruction; even a full-packet reread has a distinct prompt from the initial read. The source validity rule uses case and whitespace normalization and complete word boundaries. Score one answer per source by normalized whole-answer tokens; keep signed numbers and decimals.

Before inference, add same-family gap controls for both lead directions. On exactly the packets where cross-family filling would call the other model, give the original model a fresh full-packet reread instruction and fill only its initial gaps. Preserve every originally valid span. Report their separate accuracy, calls, tokens and correct-minus-wrong utility. This control distinguishes the possible value of a different family from simply taking a second look.

## Replaying the benchmark

Use Python 3.13 with DuckDB 2.0.1 and the [pinned development Parquet](https://huggingface.co/datasets/din0s/asqa/blob/084060f16b46f3165318f760b2339208b19a0bde/data/dev-00000-of-00001-58a9a40c6e69f07b.parquet). The loader verifies the SHA-256 before selecting questions. All 90 documents have at least one independently annotated full alias literally present under the grounding rule. Taking the Wikipedia title as the answer scores three of 90. Twenty documents have multiple accepted aliases, and 39 of 41 packets have disjoint aliases across all of their sources.

Run `python asqa_slots.py acquire dev.parquet journal.jsonl` once with the two pinned models already installed. The same command replays offline once sealed. Use `python asqa_slots.py replay dev.parquet journal.jsonl --expect-sha256 DIGEST` with the published digest to verify a specific acquisition independently. Per-packet outcome strings in source order use A for correct, B for an incorrect grounded answer, and C for a missing valid answer. The descriptive 95% percentile interval resamples 41 whole packets with replacement 5,000 times, then recomputes the difference in pooled slot accuracy. The experiment is a supplied-passage adaptation of ASQA; its score does not represent the official long-form leaderboard.

## Results

| Policy | Correct / 90 | Grounded alias misses | Missing | Fully correct / 41 | Calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed Qwen | 50 | 17 | 23 | 16 | 41 | 19,600 |
| Fixed Llama | 38 | 20 | 32 | 8 | 41 | 18,787 |
| Fill Qwen gaps with Llama | 52 | 21 | 17 | 16 | 58 | 28,065 |
| Reread Qwen gaps with Qwen | 50 | 17 | 23 | 16 | 58 | 28,472 |
| Fill Llama gaps with Qwen | 51 | 22 | 17 | 16 | 65 | 30,022 |
| Reread Llama gaps with Llama | 40 | 20 | 30 | 9 | 65 | 29,818 |
| Read conflicts again without suggestions | **53** | 20 | 17 | **17** | 90 | 40,961 |
| Read conflicts with anonymous suggestions | 52 | 21 | 17 | 16 | 90 | 41,477 |

The primary peer fill recovered two strict aliases and supplied four additional spans that missed their annotated aliases. Both rescues came from one baseball question, naming two opponents from different passages. It added zero fully correct packets. The request-clustered 95% descriptive interval for the accuracy change versus fixed Qwen was 0.0 to 6.82 percentage points. With a reward of one for a correct answer and a penalty of one for a grounded alias miss, peer fill scores 31 and fixed Qwen scores 33.

Source grounding alone does not establish that a span answers the question. One source supported a character name when the reference named the actor. Another supplied “the Beast” for the reference “Beast”. After inspecting that miss, an article-insensitive whole-answer sensitivity check scored 53 for the primary fill and 50 for fixed Qwen. The table retains the frozen exact metric. Of the 23 original Qwen gaps, 17 were explicit nulls and six were unsupported spans. Every same-family Qwen reread produced the same parsed grounding as its initial response. Llama changed parsed grounding on two of its 24 gap-triggered rereads.

Eight packets had 12 source-level disagreements between valid spans. Providing the competing answers to the rereader scored one fewer strict alias than rereading those sources without suggestions, at the same call count. Across all fixed and conditional experiments, 139 unique local requests used 63,954 server tokens. [Sealed receipt digest, per-packet outcomes and complete accounting](asqa-results.json)
