# Does handing off an explicit factual abstention help?

On 357 verified questions in six topics, Claude Sonnet 4 opened with an explicit expression of uncertainty 31 times. Using GPT-5 for those 31 answers added **14 correct and 16 incorrect** answers. One remained unattempted. If a correct answer earns one point and an incorrect one costs one point, the handoff lost two points. The break-even penalty for a wrong answer was 14/16 of the value of a correct one. In the reverse direction all three flagged GPT-5 answers remained unattempted after the Claude handoff.

| Policy | Correct | Incorrect | Unattempted | Correct minus incorrect | Recorded calls | Historical USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Claude Sonnet 4 | 43 | 73 | 241 | −30 | 357 | 0.593 |
| Claude, then GPT on its explicit opening | 57 | 89 | 211 | −32 | 388 | 0.989 |
| GPT-5 | 191 | 153 | 13 | 38 | 357 | 4.513 |
| GPT, then Claude on its explicit opening | 191 | 153 | 13 | 38 | 360 | 4.519 |

The opening-text detector recognized 31 of Claude's 241 source-graded unattempted responses. Each substitution uses a peer response generated independently on the original question. Neither the routing trigger nor the corroboration rule sees reference answers or grader verdicts. The scored verdict is LLMRouterBench's archived A/B/C grading, verified against its binary score. We aligned the official question and answer to Google's independently curated SimpleQA Verified release. An archived grader can still be wrong. Eleven of the 14 source-graded rescues contained the verified answer verbatim under normalized casing and whitespace. [Primary results, costs and matched-random expectation](results.json) · [SimpleQA Verified](https://huggingface.co/datasets/google/simpleqa-verified/tree/0dc97e0d28d8233463e005cdc4475cc2a13ba2dc)

## Require independent corroboration before replacing the abstention

After seeing the 14 correct and 16 incorrect additions, we fixed a stricter policy. For a flagged Claude response, ask GPT-5. If its proposal is unhedged and at most 12 word tokens, ask Gemini 2.5 Pro. Accept only when the complete proposed token sequence occurs contiguously in an unhedged witness answer of at most 30 tokens. Otherwise preserve the original Claude answer. Check the old six topics retrospectively, then apply unchanged on previously unexamined history and politics questions. The additional witness must also have a usable archive record, yielding slightly different cohort sizes.

| Questions | Claude alone, correct/wrong | Direct GPT handoff | Corroborated handoff | Corroborated requests | Fixed GPT alone |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prior six topics, 355 | 43/73 | 57/88 | **44/73** | 413 | 191/151 |
| New history and politics, 154 | 15/30 | 21/38 | **17/30** | 180 | 75/76 |

On the new topics the rule asked GPT 14 times, asked Gemini 12 times, and accepted two answers. Both were scored correct. They named Loyola University New Orleans and October 2023, matching the respective verified references. Both were politics questions; the pooled result establishes no history-specific gain. Direct substitution gained six correct answers and added eight wrong ones. Corroboration cost $0.553 at recorded prices versus $0.257 for Claude, $0.432 for direct handoff and $2.228 for fixed GPT. The two accepted cases provide a small directional result for a cost-sensitive service that values abstention. Fixed GPT answered 58 more questions correctly than the corroborated route. [All corroboration results and eligibility](confirmation.json)

## What looked like a repeat control

We reserved the union of the two models' 500-question subset IDs from the primary cohort. On 44 independently matched reserved questions the earlier subset and later full archive had **byte-identical raw answer text for all 44 GPT pairs and all 44 Claude pairs**. On the three flagged early Claude answers the later GPT response added two correct answers and one incorrect. Using the later Claude record returned the same three abstentions. The archive cannot demonstrate that these are independent same-family generations. Equal recorded calls do not supply a stochastic-repeat control here.

## Reproduce

Use the authors' `bench-release.tar.gz` and Google's `simpleqa_verified.csv` saved as `simpleqa-verified-0dc97e0d.csv`. The scripts check both file hashes. They require the same native prompt across the compared records, a unique official key and nonempty model text. They exclude cases where the curated answer changed, track exclusions, and never send questions to a provider. The primary topics are art, sports, geography, music, TV shows and video games. The policies use only observable model text; the archive's `prediction` field is a judge's verdict. Source prices are historical and the results concern these particular model versions. [LLMRouterBench archive](https://huggingface.co/datasets/NPULH/LLMRouterBench/tree/b95870f9e60c589e82f7972c91ffa8de9ca89f85) · [Benchmark paper](https://aclanthology.org/2026.findings-acl.1881/)

```sh
python3 replay.py "$CACHE"
python3 confirm.py "$CACHE"
python3 -m unittest discover -p 'test*.py'
```

[A 1T proposer with a 235B witness](trillion.md) tests whether corroborated answers can bypass GPT-5, including a held-out topic and both fixed open-model controls.

[Disagreement with Qwen as the lead](disagreement.md) tests when a 1T peer should trigger GPT-5 and whether agreement improves selection at matched coverage.

[Calibrated second-call routing](calibrated.md) fits an accuracy signal on disjoint original SimpleQA questions and compares three large open-model families on an untouched split.

[Live two-draft synthesis](synthesis.md) compares Qwen and GPT-5 drafts under one 70B writer and a separate blinded 79.7B grader, with fixed and sparse draft allocations.

[Source-grounded ASQA answers](asqa.md) compares sparse peer fills, same-model gap rereads and anonymous adjudication on real multi-source requests.

[Independent factual synthesis replication](synthesis-transfer.md) tests whether the original two-draft result transfers to the 138 remaining questions, including a zero-call extraction control.

[Native fusion on sourced lists](qampari.md) compares independent source partitions, private revision and the production writer request on complete QAMPARI lists.

[Run the source-indexed list solver](source-list-transfer.md) with your own passages, or reproduce its independent QAMPARI comparison.

[Retrieval and source coverage](retrieval-coverage.md) compares large-model query rewrites, lexical controls, rank fusion and a fixed reader on the retrieved passages.

[Corpus-backed name repair](name-repair.md) tests naturally worded queries, controlled spelling deletions, cross-family rewrite costs and a real false correction.

[Linking ambiguous names](contextual-entity.md) compares 70B-class readers, a matched reread and independent lexical and semantic retrieval evidence on ShadowLink.

[Resolve an ambiguous mention](resolve-entity.md) with a caller-supplied candidate list and a ranked large-model second opinion.

[Selective entity linking](selective-entity.md) measures wrong links at matched answer rates and replicates ranked proposal selection on 192 fresh passages.

[Candidate descriptions and transfer](entity-cards.md) compares full and empty descriptions with identical prompts and summarizes forced-choice accuracy on 274 fresh passages.

[Category-grounded handoffs](category-handoff.md) compares independent Wikipedia evidence across Qwen-first routing, a same-family reread and direct Llama on identical menus.

[Confirmation after top-eight retrieval](shortlist-confirmation.md) compares model call orders, includes retrieval misses and measures when a second reading changes a link.

[Budgeted entity resolution](budgeted-shortlist.md) tests which passages benefit from a fixed batch of heavyweight reads.

[Eight versus twelve candidates](retrieval-width.md) tests whether expanding the retrieval shortlist changes large-model answers on fresh passages.

[Two-order adjudication](entity-runoff.md) measures whether a blinded judge can settle competing entity proposals and how often its decision changes with the presentation order.

[Grounded critique and revision](evidence-critique.md) compares two critic families and a wider unaided reading on previously unused passages.

[Example labels in a judge prompt](label-example.md) isolates the effect of showing C1 or C2 in the output-format example.

[Reader prompt transfer](reader-transfer.md) measures the same intervention on complete eight-title menus and charges both families when a fusion route consults them.
