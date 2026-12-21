# When two large factual models disagree

Qwen3-235B led both earlier factual panels. Freeze this protocol before evaluating the remaining SimpleQA Verified topic. Keep Qwen's answer as the default. Ask Kimi-K2-0905 (1T total) independently. Remove question words and common English function words from each answer and measure Jaccard overlap between the remaining token sets. Preserve numeric signs, decimals and percentages. This measures shared wording. A shared token can still belong to a false answer.

**Answer substitution.** Ask GPT-5 when Qwen returned no usable text or explicitly abstained, or when both models supply evidence tokens and their overlap is zero. In the first case deliver an available, non-abstaining GPT answer. In the second case switch to GPT only if its evidence overlaps Kimi's more than Qwen's. Otherwise keep Qwen. Compare every fixed model, simply taking GPT on the same requests, and unconditional substitution on a random subset of those requests matched in expected count. Record paired gains and losses, graded wrong answers, missing responses, calls, tokens and historical prices. None of the gates may read the grade or verified answer.

**Selective answering.** Separately rank Qwen's answers by agreement with Kimi and offer the top 50% and 80% of each evaluation batch (rounded down). Compare to ranking by Qwen's own concision, a question-hash control, and each fixed model ranked by its own concision. The tie-break for agreement is Qwen's concision followed by the question hash. All rankings put unavailable or overtly abstaining answers last. Charge each method for every queried answer, including those withheld. Report both issued texts and the grader's attempted answers, since a model can itself abstain. Calculate paired changes in correct counts at equal selection quotas. This batch comparison tests whether a cheap peer identifies reliable answers. A streaming cutoff would need separate calibration.

Use the same verified key, native prompt and subset exclusions as the [earlier three-model study](trillion.md). Retain known model failures. The nine previously examined topics form one retrospective panel. Science and technology is a disjoint topic held for this protocol. Use the already pinned public source files and archived independent answers. Source labels never drive selection. The commercial prices are historical.

Two research leads motivate different controls. BEACON estimates hallucination risk using multiple output-based signals, so measure whether adding just one peer supplies information beyond the lead's wording. TAPS compares answering policies at matched coverage, so report every selection method on the same delivery quota. Our token rule is a low-cost baseline for this question. [BEACON](https://arxiv.org/abs/2606.07528) · [TAPS](https://arxiv.org/abs/2610.16318)

For an equal-call control, rotate Kimi texts by one position among questions of the same topic sorted by normalized question. Score the unrelated text against the actual question. Reuse the same Kimi pool exactly once, preserving aggregate tokens and price. This is a diagnostic for spurious wording effects; its output still comes from Qwen.

## Benchmark

| Panel | Questions | Qwen alone | Kimi alone | GPT alone | Take available GPT | Require Kimi support |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Prior nine topics | 592 | 334 | 148 | 302 | 328 | 337 |
| Held science and technology | 117 | **65** | 34 | 41 | 57 | 63 |

Counts are correct answers. On the held topic, Qwen cost $0.00578 at source prices and the cascade cost $0.59075. Across all 117 questions GPT had 11 correct answers on Qwen misses. The disagreement trigger requested GPT on 30 questions and exposed just two such answers. It also exposed ten correct Qwen answers that GPT would spoil. The support rule switched three times, recovering neither opportunity and losing two correct answers. On the earlier topics the rule recovered 11 and lost eight. A collector failure for GPT in the prior topics is included in this study's denominator.

At a quota of 58 delivered responses, sorting Qwen by its own concision scored 37 correct and 21 incorrect. True Kimi agreement scored 35 and 23, and mismatched Kimi scored 33 and 25. At 93 deliveries concision scored 56 and 37, true agreement scored 52 and 40 (one unattempted), and mismatched agreement scored 54 and 39. Concision also led true agreement on the earlier topics at both quotas. The extra peer did not qualify for this use. Two models can name the same entity while disagreeing about its role, and correct paraphrases can share no retained words.

From this directory run `python3 disagreement.py /path/to/pinned-cache` with Python 3.11+ and `python3 -m unittest test_disagreement`. The [complete results](disagreement-results.json) include comparable random substitution, delivered/withheld counts, paired differences and historical costs. The opportunity counts use grades only after the choices to diagnose where correct alternatives were lost.
