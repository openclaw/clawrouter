# Live instruction review with two locally served large models

The primary comparison uses Llama 3.3 70B Instruct to review two candidate responses. On a slight preference or an explicit tie, a second reviewer sees the same answers exchanged. Qwen3-Coder-Next (79.7B total parameters, mixture of experts) and a second Llama read occupy exactly the same second slots. The reciprocal Qwen-first control and both single judges are scored on the same preassigned presentations.

Sixteen ordinary writing, editing and planning items and sixteen explicit-constraint items were chosen by topic before opening labels. They come from the Normal and Constraint case-study files in [LLMBar](https://github.com/princeton-nlp/LLMBar/tree/900616bff90b6c6c8e1681f7d079250637c55992/Dataset/CaseStudy). No instruction or complete pair appeared in the 419-row [archived order check](../llmbar-review-orders/README.md). This is a small, purposive sample. The Normal and Constraint cohorts answer different questions about the judges.

## Results

| Assigned presentation | Normal / 16 | Constraint / 16 | Correct / 32 | Judgments consulted | Recorded input + output tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Llama alone | 16 | 4 | 20 | 32 | 9,025 |
| Qwen alone | 16 | 3 | 19 | 32 | 8,943 |
| Llama, then Llama on uncertainty | 16 | 4 | 20 | 40 | 11,570 |
| Llama, then Qwen on uncertainty | 16 | 5 | 21 | 40 | 11,552 |
| Qwen, then Qwen on uncertainty | 16 | 4 | 20 | 36 | 10,316 |
| Qwen, then Llama on uncertainty | 16 | 4 | 20 | 36 | 10,323 |
| Requirement check, otherwise Llama then Qwen | 16 | 14 | 30 | 18 | 5,030 |
| Requirement check, otherwise Qwen then Llama | 16 | 14 | 30 | 18 | 4,984 |

On the assigned order the Qwen peer added one correct answer over the Llama reread. Starting in the opposite order, the Qwen peer lost one (20 vs 21). Across the two presentations those differences cancel. There was no reliable model-only lift here.

Fourteen constraints had a decisive local check, with 14 correct selections. Both unchecked constraint items were missed in the assigned presentation. The assigned checked route used one primary read on each remaining item and no peer reads. Counting only the model portion would misattribute nine recovered decisions to Fusion. The first implementation of the frozen check missed a newline after the priority clause and recognized zero rules. Correcting the separator restored the specified test; the model results and tokenizers were unchanged.

The full matrix used 128 native judgments, 34,966 reported input tokens and 974 output tokens. The two successful smokes used another 267 tokens. The 64 cohort calls took 164.3 seconds of summed native time for Llama and 56.1 seconds for Qwen. The separate smokes took 14.9 and 21.1 seconds including loading. The model-only Llama → Qwen route consulted receipts totaling 92.7 seconds; the lexical-check route consulted 35.1 seconds. These are subset sums of observed service times.

## Protocol and reproduction

Both Q4_K_M models ran locally through Ollama on a single Mac. The model-manifest digests, zero-based case IDs, Git blob IDs and fixed presentation rule are in [cases.mjs](cases.mjs). Both reviewers got the text from the same Fusion caller helper. The adapter supplied the helper’s five-label JSON schema to Ollama, disabled thinking and streaming, and fixed temperature 0, seed 20261221, a 4,096-token context and a 48-token output limit. No tools were provided. A simple weekday check qualified each model before its cohort.

Each model judged both presentations of every pair. The native calls were serialized by model; the scorer reuses those measured responses to evaluate the route a user would have taken. Matched self and mixed arms request the same number of judgments on the same cases. Summing their observed tokens and durations measures the consulted subset of this run. Those sums depend on prefix caching, local model residency and acquisition order. They cannot predict billed prices, concurrent throughput or uncached end-to-end latency.

The secondary check reads the explicit first-priority constraint in the user's text. A zero-call shortcut requires an unambiguous pass for one candidate and failure for the other. Two tokenizations must agree for word checks. Case-sensitive and case-insensitive checks must agree for a literal character. Unsupported instructions, including sentence count, and non-discriminating results go to the original model policy. The rule was frozen before grading.

Use Node 24+ and retain the two source files in their original `Dataset/CaseStudy` layout. The public receipts carry the parsed verdict, model/input digests, stop status, token counts and run durations. The scorer verifies the full acquisition seal and all expected native request digests before opening grading labels. Native acquisition initially specified the same five-label schema directly; replay with the public structured-output option reconstructs all 130 original request hashes.

```sh
node --test test.mjs
node score.mjs /path/to/LLMBar judgments.jsonl 25c50e6288ff19e79237f5c353598513c38896d1c4245c631689d51ccda93ea1
```

To repeat acquisition, use an existing local Ollama installation containing both exact model versions. The supplied script binds to the default loopback service and writes to a caller-chosen private run directory.

```sh
node acquire.mjs /path/to/LLMBar /path/to/private-run
node score.mjs /path/to/LLMBar /path/to/private-run/judgments.jsonl ACQUISITION_SEAL
```

A new acquisition generates its own seal. Native durations and token caching can differ between runs. An unfinished native request leaves an in-flight marker; reconcile it before resuming. The acquisition never downloads weights.

## Does the explicit check transfer?

Before opening scores for the rest of the two source files, we fixed the same rule and tested every remaining pair without calling a model. The criterion settled **34 of 73** unseen Constraint pairs and all 34 selections matched the published label. The other 39 fell through to model review. It settled none of the 43 remaining Normal pairs. There was no pair overlap with the live sample and no duplicate transfer pair. Model accuracy on the unresolved transfer cases is unknown.

The fixture passes the two independent pass/fail/unknown results to the actual caller API in the candidates’ original order. A zero-call selection requires a pass over a known failure. Both unknown, both pass, both fail, or one unknown proceed to configured review.

```sh
node check-transfer.mjs /path/to/LLMBar
```

For scale, an exploratory length-only comparison on the original 32 live items scored 21 by always choosing the shorter answer and 11 by choosing the longer. Always choosing original slot 0 or always choosing the first presented answer each scored 17. The routed check scored 30. These simple controls were computed after grading.
