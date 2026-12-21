# Can a second model use another voter's supporting observation?

A disagreement can help only if the deciding model can identify a better answer. Compare what Llama 3.3 70B does with two anonymous labels against what it does with the same labels accompanied by short observations from their authors. Qwen3-Coder-Next (79.7B total parameters) provides the other vote.

## What each model receives

Both models independently receive the same question, original options and JSON schema. Each returns one short supporting observation and its chosen label, with temperature zero and a 96-token completion cap. On a disagreement or missing label, the deciding Llama receives the original question again in each of three conditions:

- Blind repeat of the original request.
- Two anonymous proposed labels.
- The same two labels with their original supporting observations attached.

Only the peer records change. The original option order, output schema, model and cap stay fixed. The reviewer may pick any original label. The two peer conditions each run in both proposal orders. Within each workload and each agreement/disagreement group, the first assigned presentation alternates between Qwen-first and Llama-first. The main route uses that assigned presentation. A secondary route buys both presentations and accepts a revision only if both return the same valid label. Otherwise it returns the original Qwen answer.

The ordinary route stops on a valid agreement. Three agreements per workload, picked by a separate fixed hash before grading, also receive every review condition as an audit. Those six audits are excluded from the ordinary route's cost and decisions. An invalid response is an abstention. Both source observations are charged even for label-only review and for agreements. This holds generation constant while measuring what the reviewer does with the text. A service that solicits bare labels can have different costs.

The budgeted Qwen single gets its original request and schema with the completion limit set to the assigned evidence route's actual total tokens on that question minus Qwen's measured prompt tokens. Replay checks the original and repeated prompt counts and the realized prompt-plus-completion bound on every row. This isolates headroom for the same worker instruction; the request still asks for a short observation. The workload-routing baseline spends one call and picks the worker using only the [preceding disjoint trial](LIVE.md).

## Reciprocal adjudication

After sealing the first experiment, run Qwen as the deciding model on the very same selected cases. The secondary runner verifies that each Llama request in the original seal matches the request it is about to send apart from the model tag. It acquires one blind repeat and four peer presentations per selected case. It uses a child receipt directory bound to the original seal.

Compare both judges on the same initial disagreements and audit agreements. A conservative staged policy asks Llama first. If it proposes replacing a valid initial Qwen choice, ask Qwen independently to adjudicate the same anonymous records. Accept that change only if Qwen agrees with Llama's revision. A missing revision keeps Qwen's answer. If Qwen initially abstained, deliver a valid Llama review. Count the extra confirmation whenever consulted. The single-call control was budgeted against the primary one-judge route.

## Inputs and qualification

Use 48 independently keyed validation questions each from CommonsenseQA and HellaSwag. Each full-test question matches unique official content and its ordered choices and answer key. Remove earlier archived questions across workloads, the prior 80 live questions and ten questions screened out by topic before acquisition. Within each workload take the lowest SHA-256 values of `peer-choice-v1/` followed by the canonical ID. Freeze visible questions separately from keys; the acquisition program never loads the keys. Public benchmarks may have appeared in model pretraining. [Source pins](everyday-sources.json) · [Pinned full-test artifact](https://huggingface.co/datasets/ulab-ai/FusionBench/tree/3ccab4823df6c633891fec42aad74e75495f2f8b/full_test)

Live calls use the existing local OpenAI-compatible chat endpoint. The runner verifies the installed model digests, checks the returned model identity, and writes exclusive per-request reservations and private receipts. The seal binds request-body hashes, normalized ballot receipts (label, support, status, usage and timing), visible inputs and server inventory. Invalid completions are recorded as abstentions without their raw text. Stored receipts are reused across policies. Scoring and rechecking a sealed run are offline. The acquired calls are batched by model and stage; request times reflect this order and local cache state. Supporting observations are model-generated and can contain errors.

## Reproduce

Use the [source cache layout](AGREEMENTS.md) and the [pinned quantized models](../live-ordinal-instructions/cases.mjs). Regenerate the prior visible cohort to exclude it. This step needs only the official files and two cached prediction shards. Keep the new study directory private.

```sh
umask 077
uv run --no-project --with duckdb==2.0.1 python live_prepare.py "$CACHE" "$CACHE/live-voter-instruction-v1"
uv run --no-project --with duckdb==2.0.1 python peer_prepare.py "$CACHE" "$RUN"
node peer_acquire.mjs "$RUN"
node peer_score.mjs "$RUN"
node peer_crossover.mjs acquire "$RUN"
node peer_crossover.mjs score "$RUN"
```

An unresolved attempt stops further acquisition. A sealed run with a missing receipt or an unrecognized inventory entry fails verification.
