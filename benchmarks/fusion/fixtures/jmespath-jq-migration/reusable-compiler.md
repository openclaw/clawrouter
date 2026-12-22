# Paying for a reusable translator once

A December study preserved execution-verified model interventions as skills for later tasks. Test a concrete variant on a migration workload. A larger model writes a reusable compiler from the documented JMESPath syntax tree to jq. The same compiler can translate additional queries without another model call. This changes both the representation and the amount of semantics given to the writer. [Intervention-to-Skill](https://arxiv.org/abs/2612.05100) · [JMESPath specification](https://jmespath.org/specification.html) · [jq manual](https://jqlang.org/manual/v1.8/)

[Large Language Models as Tool Makers](https://arxiv.org/abs/2305.17126) separates tool generation from use and spreads the generation cost across later requests. [LIBRA](https://arxiv.org/abs/2611.05445) checks candidate tool compositions before adding them to its library. This trial tests an executable translator on unseen expressions. Its native correctness and model-call counts are separate from the retrieval metrics in LIBRA.

Before collecting responses, freeze three compiler requests and the exact transfer panel. Qwen3-Coder-Next 80B writes two independent compilers, seeds 37 and 113. Llama 3.3 70B writes one at seed 113. Every compiler sees identical generic AST and language semantics; it receives zero evaluation expressions, documents or outcomes. Allow 4,096 output tokens per compiler. Run the model-written code only inside the pinned offline Python container. It receives one parsed expression and returns a jq filter. Run that filter in the separate pinned jq grader.

For each expression, start with the first Qwen compiler. If an alternate gains a public pass while preserving all prior passes, use its filter. Compare the second Qwen compiler and Llama as alternates at the same two model calls per cohort. The four public checks are available to the rule; every held input stays out of selection. Require all public and held inputs for a full solve. Report component compilers, paired changes, both checked combinations, historical and transfer panels, and which one-time generation costs can be amortized. Charge even a capped or malformed compiler. Also collect one independent direct translation from Qwen and Llama on each transfer expression using the original short-answer protocol. Use the previously measured code-span correction for those direct translations. A separate comparison with equivalent semantic instructions given to a per-query writer would be needed to isolate the effect of reuse on accuracy.

The original 42 expressions are diagnostic. For the transfer, exclude every parsed expression from that panel, then take the next six eligible expressions per file under the same hash ordering and prerequisites. Freeze the resulting manifest before the compiler draws. Corpus inputs may repeat across expressions; reject AST overlap between cohorts. Reports use complete query counts and exact request/token inventories. Reuse the existing weights, native binaries and caches. No paid inference.

The first Llama call (seed 113) reached the client's 300-second read timeout. Its original journal contains one dispatch, no result and no usage. The two planned Qwen requests had not started. Preserve the exact missing receipt, count it as a call and keep the primary comparison. Before observing any compiler or transfer answers, register a separate Llama recovery draw with seed 241 and a 900-second deadline on the same endpoint. It uses the same prompt and token limit. The recovered route has three attempted generations including the timeout; its completed-call and token subtotals are reported separately.

A separate per-query control isolates the richer domain instructions. Freeze it before inspecting transfer grades or any returned compiler. Give Qwen seed 37 the identical AST vocabulary and language-semantics paragraphs, the concrete tree, the source query and its original example. Ask it to emit the jq filter for this case. Match the compiler request's context and output ceilings (12,288 and 4,096). Collect once per transfer expression. Apply the same public-verified single-line span handling as to the brief direct controls. This gives the per-query writer at least the source information available to the reusable compiler. Compare correctness, calls and observed tokens. The cohort uses one draw per treatment.

**External documentation panel.** Freeze all 16 standalone EC2 volume queries in the [AWS CLI filtering guide](https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-filter.html) whose published JSON result matches the guide's unfiltered three-volume example under the reference engine. Exclude examples with server-side filters, incomplete output, invalid JSON or a result inconsistent with that example. The original source document and query/result pairs are checksum-bound. Use four public documents and deterministic held perturbations per expression. This is a published operator workflow with simulated input variation, independent of the compliance source. Apply the same frozen compilers and public selection rule with zero additional model calls. No per-query baseline was collected for this supplemental panel.

The original Llama attempt had a 300-second client read deadline. The resumed Qwen calls and the fresh Llama draw used 900 seconds. The cost report includes each received duration and explicitly compares both Qwen completions with the original 300-second limit. A timed-out call has unknown usage. Equality of scheduled calls alone does not imply equal resource use.

A diagnostic after observing zero complete suites from the recovered Llama compiler found a missing standard-library import. Its field emitter references `json.dumps`. Adding only `import json` made a one-field smoke query emit a valid filter. Measure that single packaging correction separately across all three panels, without changing the frozen compiler pool or sending another request. Report how many filters can be emitted, how many pass the public panel, and how many survive all cases. This follow-up uses the same previously graded tasks.

### Native reproduction

The compiler library is small enough to ship in the fixture. Each nonempty source has a request identifier and a SHA-256 digest. From this directory, with the pinned jmespath.py, jq and offline container image described in the fixture README, run:

```sh
python3 -B inputs.py "$cache" --fetch
python3 -B aws_examples.py "$cache" --fetch
python3 -B compiler_grade.py "$cache" --check-bundle
python3 -B import_sensitivity.py "$cache" | cmp - compiler-import-results.json
node compiler-score.mjs | cmp - compiler-results.json
```

Native replay checked all four recorded compiler attempts on all 100 expressions, including the unavailable artifacts. The 400 result vectors matched the published grades. The per-query controls publish usage and per-case grades; regenerating their native results from the same responses requires the original sealed receipts.

Adding the missing import to Llama increased the number of filters emitted from 3 to 85 across the 100 expressions. Only one of the 85 passed its full suite, on the transfer panel. Generating executable text and translating the source expression correctly are separate checks.

### Observed results

| Reusable artifact | Original (42) | New compliance expressions (42) | AWS CLI (16) |
| --- | ---: | ---: | ---: |
| First Qwen compiler | 5 | 5 | 0 |
| Second Qwen compiler | 0 | 0 | 0 |
| Llama compiler, original draw | 0 | 0 | 0 |
| Llama compiler, recovery draw | 0 | 0 | 0 |

One Qwen compiler generation solved 5 new expressions. Calling Qwen once for each expression with the same semantic instructions solved 3 of 42. The brief per-query controls solved 2 with Qwen and 1 with Llama. Each count requires every public and held document to match the reference. The new queries share the compliance corpus and reference engine with the original panel. The AWS guide contributes 16 queries about one service and one source document.

The one-time Qwen compiler consumed 539 input and 3,000 output tokens in 67.9 seconds. The informed 42-call control consumed 26,659 input and 70,697 output tokens in 1,294.8 summed seconds. Both Qwen compiler draws finished within the original 300-second deadline. The second exhausted the 4,096-token limit. Llama's fresh recovery took 360.0 seconds. Its original timed-out request has unknown token usage. These are local model-server durations; they exclude both verification and queueing outside the request.

Every public-checked two-attempt portfolio finished with the same number of full solves as the first Qwen compiler. The three-attempt recovery portfolio also preserved that total. Four compiler dispatches plus 126 independent per-query controls were scheduled across the whole study. New paid API charges were zero. Native execution and local inference still consumed compute.
