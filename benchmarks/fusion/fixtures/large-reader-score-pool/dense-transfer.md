# Does a 405B reader help on the questions a 79.7B reader defers?

A local Qwen3-Coder-Next anchor deferred 25 of 96 questions using a prespecified confidence rule. Substituting historical Llama 3.1 405B answers for those 25 produced **77/96**. Llama 3.1 70B on the identical handoffs scored **71/96**. The 405B peer rescued seven 70B decisions and spoiled one (exact two-sided paired p = .070). Direct 405B scored **78**, and direct Claude 3.5 Sonnet scored **79**. The handoff failed its quality gate against the strongest direct reader.

| Policy on the same 96 items | Correct | Logical reads |
| --- | ---: | ---: |
| Qwen primary | 72 | 96 |
| Qwen on the opposite menu order | 78 | 96 |
| Llama 3.1 8B / 70B / 405B direct | 58 / 69 / 78 | 96 each |
| GPT-4o / Claude 3.5 Sonnet direct | 70 / 79 | 96 each |
| Qwen with 8B / 70B / **405B** handoff | 71 / 71 / **77** | 121 each |
| Qwen with local Llama 3.3 70B handoff | 76 | 121 |
| Qwen with GPT-4o / Claude handoff | 71 / 75 | 121 each |

The anchor kept its emitted option if that option received at least 0.90 probability after normalizing its four complete label scores. Otherwise it deferred. The gate caught 14 of the anchor's 24 mistakes and also escalated 11 correct answers. Llama 405B rescued eight anchor errors and spoiled three correct answers (p = .227). Ten confident anchor errors never reached any peer. The 405B policy scored 30/32 on management, 26/32 on econometrics and 21/32 on public relations. The result file includes every control by subject.

All 96 local menus matched the public HELM question, ordered choices and single reference exactly. One item had two historical instances with identical references and all five answers. It contributed once. The existing projector checked source bytes, request alignment, displayed choices and official exact-match scores. Across its 1,975 source instances, all five historical models received the same rendered request apart from model identity. The native Qwen and Llama 3.3 readers received a different zero-shot request and reordered choices. Both checkpoints and serving conditions also differ across historical and live sources. The comparison between the historical Llama sizes holds the prompt fixed. Logical reads in this hybrid replay do not estimate hosted price or latency.

## Reproduce

Use the public observations from the [native reader study](local-labels.md) and the [generation-pinned Stanford HELM files](../helm-large-model-votes/dense-peer/sources.jsonl). The scorer checks the portable observations against that study's digest. From this directory, point the commands at the existing caches. On a new machine the optional fetch commands retrieve missing public inputs.

```sh
python3 -B fetch.py "$GOLD_CACHE" --native-gold
python3 -B ../helm-large-model-votes/dense-peer/panel.py "$HELM_CACHE" --download > /dev/null
uv run --no-project --python 3.13 --with pyarrow python -B dense_transfer.py "$GOLD_CACHE" "$HELM_CACHE" | diff - dense-transfer-results.json
python3 -B -m unittest -q test_dense_transfer
```

[Full results](dense-transfer-results.json) · [Stanford HELM MMLU](https://crfm.stanford.edu/helm/mmlu/latest/) · [Post-answer escalation research](https://arxiv.org/abs/2609.26913)
