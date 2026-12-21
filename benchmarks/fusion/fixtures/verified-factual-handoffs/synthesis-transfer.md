# Independent factual synthesis transfer

The initial 64-question experiment found two additional exact matches from a second independent draft, one of them a formatting change. Run the frozen benchmark on all 138 remaining questions before judging whether the gain transfers. The pinned original question list has 202 eligible items. Verify its first 64 question hashes against the published discovery manifest, require unique IDs, then consume the remainder in the original order. The evaluation split is independent of our earlier trial; these public questions could have been seen during model training.

Use the same four conditions, two public archives, pinned writer, blinded local evaluator, output cap, sampling, normalization and sparse trigger. The first 64 positions are a multiple of four, so continuing the rotation preserves both condition ordering and the 69/69 order balance in the joint arm. The primary endpoint is the paired whole-answer exact change versus the Qwen-only rewrite. Report each fixed rewrite and raw model too, since selecting a weak comparator overstates a benefit. Also report sparse versus equal-count hash selection, wrong answers, tokens and archive prices. The primary endpoint and control arms are frozen before acquisition. No hosted model requests.

For a zero-additional-call formatting comparison, take a single unambiguous bold phrase of at most 12 words from Qwen if all bold spans agree. Otherwise take its final nonblank line if at most 12 words, else keep the raw answer. This comparator was specified using prior data. Apply exactly the same whole-answer scorer; it has no independent semantic rating.

## Results on the remaining 138 questions

| Input to the same 70B writer | Exact | Blind semantic correct | GPT draft requests | Historical draft USD | Writer tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Question only | 4 | 9 | 0 | 0 | 13,709 |
| Qwen draft | 44 | 64 | 0 | 0.00685 | 23,696 |
| GPT draft | 30 | 54 | 138 | 2.06520 | 15,694 |
| Both drafts | 44 | 63 | 138 | 2.07205 | 25,699 |
| Sparse GPT | 44 | 64 | 22 | 0.41034 | 24,199 |
| Equal-count hash | 44 | 64 | 22 | 0.46009 | 24,005 |

The primary exact comparison had zero gains and zero losses (paired two-sided p = 1). This did not reproduce the two exact gains on the initial 64. Against the Qwen-only rewrite the joint writer gained two semantic matches and lost three. The sparse trigger and equal-count hash each made 22 GPT requests and produced the same correctness vectors as the Qwen-only rewrite on both metrics. GPT and Qwen remained independently useful as drafts: the two single-draft rewrites disagreed in correctness on 60 questions and the joint writer answered 33 of those correctly. It kept all 29 cases where both single-draft rewrites were correct and solved one of the 49 where both were wrong by the blind grader.

Inspection of all five semantic changes against the official keys found one genuine date correction and three regressions: an incorrect lake count, an incorrect suspension date and a correct actor name weakened by adding an incorrect alternative. The remaining apparent gain, including the single case credited only to the joint rewrite, was a grader inconsistency. The question specified day/month/year. The Qwen-only answer gave `1/8/1880` and the joint answer `01/08/1880`; both denote the keyed date. The frozen table keeps the original verdicts. Counting those two strings consistently leaves one gain and three losses among the five changes.

Raw Qwen scored 69 and raw GPT scored 56 on that same semantic grader, compared to 63 and 54 on the original archive's grades. Against raw Qwen the joint answer gained two and lost eight on semantic correctness. Raw exact scores were zero for Qwen and 22 for GPT. Mechanical short-answer extraction from Qwen recovered 29 exact matches at zero additional model calls. Rewriting can improve agreement with a short reference string while losing correct information. Both inputs were usable and distinct for every question, no draft needed truncation, and no local response hit its length limit.

The run used 552 local Llama 3.3 writer calls (78,798 tokens) and 598 distinct blinded Qwen3-Coder-Next grades (80,359 tokens). The acquisition verified both installed model digests before and after. Historical draft prices exclude the writer; the experiment made zero new paid requests. The public questions and single automated semantic evaluator limit generalization. The evaluator shares a model family with the Qwen draft. This tests controlled benchmark instructions. The production Worker prompt and a deployed route require separate qualification.

Run `python3 synthesize.py replay CACHE JOURNAL --remaining --expect-sha256 722a1bcbe18272536b0843eab766a83cd76a1767bc078fe3c49d3738d0cabba7` to reproduce from the sealed receipts. [Metrics and per-question grade vectors](synthesis-transfer-results.json) · [Initial 64-question trial](synthesis.md)
