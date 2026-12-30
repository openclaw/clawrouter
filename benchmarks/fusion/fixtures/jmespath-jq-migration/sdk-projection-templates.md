# Reusing a checked projection across AWS services

## Frozen protocol

Use the SDK panel and splits pinned in `sdk-panel.json`. Include every projection in the denominator. Derive eligible syntax patterns exclusively from split A. Require at least two A queries with the same field-renamed AST fingerprint. For each eligible pattern take the lowest query ID in A as its training example. Keep all B services out of construction. This is a fresh intervention on a previously scored workload.

For each pattern ask the installed Qwen3-Coder-Next 80B and Llama 3.3 70B checkpoints for a jq filter parameterized by the field names, which the caller binds as JSON strings in AST traversal order. Give both the same semantics and the first public example. Run each on the representative's four public cases and the existing supplemental probes. On a failed Qwen filter, give its original answer and its first failing public input, expected value and execution result to Qwen and Llama separately. Use identical repair prompts, seed, context and output limits. Retain direct Llama as an independent control. Allow at most eight local API calls, 768 output tokens each. Preserve failed or truncated attempts. No remote inference spend.

Before transfer, admit only complete filters passing every public check on the representative. On B, use the same strict per-query gate and score all held shape, drift and official cases. Count correct deliveries, wrong deliveries and abstentions. Report directly usable Qwen and Llama filters, Qwen with each repair, and a zero-inference comparator implementing object-only field access, one-level flatten and null-eliding list projection on field chains. Count an unknown pattern as an abstention in every learned route. Inspect correct and incorrect deliveries on the marker-removal audit as a sensitivity. Compare with the archived per-query Qwen controls on exact matched IDs. The primary claim requires more correct deliveries at zero additional wrong deliveries on B. A peer advantage requires beating the matched self-repair route. Count distinct templates as well as services and queries.

## Results

The migration CLI exposes the checked filter through `--projection-first`. The checked field-projection filter delivered 40 of 51 queries across the split B panel, with zero wrong deliveries and 11 abstentions. It passed all 1,060 admission checks and all 500 held responses attached to those 40 queries, including 24 official SDK examples. Removing probe-equivalent held responses preserved every query verdict. The previously shipped strict lookup and compiler pool abstained on all 51.

| Route | Correct | Wrong | Abstained | Construction calls | Serving calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen template | 0 | 0 | 51 | 2 | 0 |
| Llama template | 0 | 0 | 51 | 2 | 0 |
| Qwen then Qwen repair | 0 | 0 | 51 | 4 | 0 |
| Qwen then Llama repair | 0 | 0 | 51 | 4 | 0 |
| Checked field projection | 40 | 0 | 11 | 0 | 0 |

The four model routes share their Qwen first draws. Eight unique HTTP requests completed on the local Ollama API, with 2,412 input tokens, 366 output tokens and 138.51 summed request seconds including model loading. All returned a stop receipt. The two checkpoints used Q4_K_M weights. New commercial inference cost was $0.

Both direct Qwen templates failed the public representative, one by emitting several values and the other by returning a single wrong value. Both Llama direct templates used inline Markdown. Removing their backticks still failed the public example in both cases. Every repaired template also failed on its training representative. This left zero admitted model templates to serve. Only two independent construction patterns were tested. The 38 test queries matching those patterns reuse field structures across services.

The test panel contained 13 services and 635 held responses, of which 27 were official SDK examples. On the 29 queries with archived per-query Qwen answers, Qwen delivered 0 correct and abstained on 29. The checked projection delivered 22 correct and abstained on seven. Regrading all 1,090 public, probe and held cases across those matched queries reproduced the archived verdict vectors. The new run used sandboxed native macOS jq 1.8.2 because the local Docker endpoint did not respond. The SDK source, reference interpreter, case groups, equality and acceptance rules followed the frozen Linux benchmark.

## Reproduction

Use the pinned SDK, jq cache and reference interpreter described in [the SDK fixture](sdk-transfer.md). The bundled attempts include the prompt, first public failure supplied for repair, checked filter, request and response digests, usage and duration. To reconstruct each request, use `draws.request` with seed 37 for a direct answer and 113 for a repair, setting `num_ctx=8192` and `num_predict=768`. The direct message is the user prompt. The repair appends the Qwen draft as an assistant message followed by the feedback as a user message. The archived direct and repair journals respectively seal to `c1250a3abfa1382669eb91497a752eba665dbb220f4cc2fb71c96f8188611d89` and `a20bc51dcf4d6c3d15a9602d1c02c7a3a5de0d241f89532e9acf43c9fbe8c1aa`.

From this fixture directory, regrade the model outputs and deterministic comparator with the existing offline Linux container. Add `--verdicts` to print the per-query checks and `--verify-controls` to re-execute all 29 matched Qwen answers when the sealed journal is available. The oracle test uses a local jq executable.

```sh
python3 -B sdk_templates.py "$cache" "$sdk"
python3 -B -m unittest test_field_lookup test_projection_oracle
```
