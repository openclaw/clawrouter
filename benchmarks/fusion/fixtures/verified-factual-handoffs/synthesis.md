# Does a second draft improve a factual answer?

Give one Llama 3.3 70B writer the same question and instructions in four conditions: no drafts, Qwen3-235B alone, GPT-5 alone, or both. The two drafts are real independently produced answers, without provider labels added by the experiment. The writer can compose its own answer. Alternate their order across questions and rotate the four acquisition conditions. Ask for a short complete answer or UNKNOWN. This isolates what adding the second draft changes relative to rewriting one draft. [LLM-Blender](https://arxiv.org/abs/2306.02561)

Use a separate 64-question sample from the reserved original SimpleQA subset. Exclude all Google Verified originals and the earlier calibration sample. Select by salted question hash before generating answers. Reuse the two original full-test drafts. Truncate each to the first and last 1,750 characters when necessary. Pin writer and evaluator by their locally installed model digests. No labels, references, topics or model identity metadata enter the writer's prompt.

The primary comparison is whole-answer exact match of the two-draft writer against the Qwen-only writer. Normalize Unicode, case, whitespace and external formatting. Also grade each distinct nonempty proposal with Qwen3-Coder-Next 79.7B, blind to its origin. Compare both drafts under that same evaluator and report their archived native verdicts. An automated evaluator may prefer some wording and may share biases with Qwen. Keep all invalid and unattempted outputs in the denominator. Report the actual compute for answer generation and for independent grading separately. An archived price is not a charge for new local tokens.

The acquisition journal uses a local exclusive lock, a flushed start record per unique request, and the exact prompt hash. Replays require all expected receipts and reject extras. Keep raw replies local. The case set and zero-temperature prompts are reproducible. Fresh model runs need not be byte-identical.

Before inspecting new answers or grades, register a secondary sparse policy. A Qwen answer over 80 words had the lowest populated nonmissing length-group confidence in the preceding disjoint fit. Acquire Qwen on every question. Ask for the GPT draft only on a missing, explicitly abstaining or over-80-word Qwen response under that fitted study's grouping. Give the writer both drafts on those cases and only Qwen elsewhere. Compare the source price, actual writer tokens and paired outcomes to Qwen-only rewrite, full two-draft synthesis, and an equal-number question-hash allocation (salt `synthesis-gpt-control:`). Report the number of GPT calls and distinguish this secondary question from the original primary comparison.

## Outcome

All 64 questions supplied two usable, distinct drafts; none required truncation. The same writer produced 256 answers. The separate evaluator graded 269 distinct anonymous proposals, including raw drafts. Only one writer answer hit its length cap. The completed local run used 74,956 measured tokens and zero new paid inference. [Metrics and per-question grades](synthesis-results.json)

| Input to Llama | Exact / 64 | Blinded correct / 64 | GPT draft calls | Historical draft USD | Local writer tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Question only | 4 | 7 | 0 | 0 | 6,456 |
| Qwen only | 23 | 31 | 0 | 0.00345 | 11,517 |
| GPT only | 19 | 32 | 64 | 0.82835 | 7,326 |
| Both drafts | **25** | **34** | 64 | 0.83180 | 12,436 |
| Sparse second draft | 24 | 33 | 14 | 0.21040 | 11,868 |
| Equal-count hash | 25 | 32 | 14 | 0.17172 | 11,642 |

Against the Qwen-only rewrite the two-draft condition gained two exact matches and lost zero (two-sided paired exact p = 0.50). One gain only changed the formatting of two already correct years. The other corrected a video-game answer. The blind grader credited three factual corrections over the Qwen-only rewrite and no losses: a television elimination week, a video-game name and a song title. Against the GPT-only rewrite it gained eleven and lost nine by that grader. The raw Qwen and GPT drafts scored 32 and 33 respectively under the common grader, versus 31 and 32 under their archived grades. The raw Qwen answers had zero whole-answer exact matches because the original format allowed explanatory prose.

Of 21 questions where both single-draft rewrites missed under the grader, joint synthesis recovered zero. Of 23 where exactly one rewrite was right it recovered 14; it retained all 20 where both were right. The same pattern holds under whole-answer exact match. Every grader-correct joint answer was also correctly answered by at least one single-draft rewrite. The blind writer also got one of the three incremental semantic gains correct, so these outcomes cannot identify how the writer reached its answer. The sparse policy used 50 fewer GPT calls and gave up one correct answer to full fusion on each metric. Against the equal-count hash it won by one graded answer and lost by one exact match. This sample does not establish a general cost-effective gate or a production default.

Run `python3 synthesize.py acquire CACHE JOURNAL` with the two pinned models already available to the local Ollama server. Use `python3 synthesize.py replay CACHE JOURNAL --expect-sha256 DIGEST` for a fully offline replay, using the digest in the results file. A sealed acquire also replays offline. For an existing complete acquisition without a seal, `seal` verifies that every expected request is present before writing one. Published per-question grade vectors allow counting the paired results without the local journal. The whole experiment uses benchmark instructions; production Worker prompts need their own validation.
