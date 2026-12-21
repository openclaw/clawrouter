# Does the Qwen-first handoff finish a batch sooner?

Six consecutive batches of eight previously unused ShadowLink passages ran through the local CLI on one 128 GiB Apple M5 Max running Ollama 0.40.18. The single-reader baseline used Llama 3.3 70B. Both handoffs used Qwen3-Coder-Next first and escalated disagreement with retrieval to Llama. The grouped schedule ran all first readings before any escalations. Each batch used a different permutation of the three schedules, covering all six possible orders. There was no warm-up.

| Schedule | Correct / 48 | Qwen / Llama calls | All six batches | Server-reported load | Within-batch model changes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct Llama | 40 | 0 / 48 | 134.8 s | 17.0 s | 0 |
| Handoff per packet | 37 | 48 / 18 | 420.7 s | 366.3 s | 34 |
| Grouped handoff | 37 | 48 / 18 | 150.2 s | 84.3 s | 6 |

| Batch | Execution order | Direct (s) | Per packet (s) | Grouped (s) |
| ---: | --- | ---: | ---: | ---: |
| 1 | direct, serial, grouped | 19.8 | 117.9 | 15.0 |
| 2 | direct, grouped, serial | 12.3 | 52.6 | 22.6 |
| 3 | serial, direct, grouped | 26.6 | 48.3 | 32.4 |
| 4 | serial, grouped, direct | 24.8 | 51.3 | 17.2 |
| 5 | grouped, direct, serial | 20.2 | 78.3 | 34.3 |
| 6 | grouped, serial, direct | 31.1 | 72.3 | 28.7 |

The grouped schedule finished earlier than the per-packet schedule on 6/6 batches and earlier than direct Llama on 3/6. Grouping changed 0 of 48 handoff answers. Relative to direct Llama it corrected 0 answers and spoiled 3.

Wall time covers CLI launch through the final JSON output, including the local server, usage parsing and journal writes. Native load time is the sum of Ollama’s per-request load_duration across the observed reads. Batch throughput and model residency depend on the host. These measurements do not estimate interactive time to first answer, provider billing or a service-level latency percentile. [Ollama native duration fields](https://docs.ollama.com/api/chat)

## Reproduce

The benchmark needs the pinned ShadowLink source cache and the two existing local checkpoints for fresh acquisition. Use a new private output directory. Each timed trial writes immutable input, result and output hashes alongside a sealed native journal and before/after model residency. Replay verifies all 18 CLI outputs and native durations without calling a model.

```sh
python3 -B serving_crossover.py acquire /path/to/shadowlink /path/to/new-campaign
python3 -B serving_crossover.py replay /path/to/shadowlink /path/to/completed-campaign --expect-sha256 2d0e76bfafaa805627e5fa10cf301086f14c2a5452c4eb1ec4bec605386d3938
```

This published acquisition finished in one monitored invocation. Its original records contain monotonic durations and residency snapshots. The original format omitted absolute trial timestamps and the executable fingerprint. New acquisitions also record those fields and reject incomplete campaign directories before any inference. The [sealed aggregate](serving-crossover-results.json) contains the original measurement checksum and per-block counts.
