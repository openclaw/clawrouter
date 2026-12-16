# No-reasoning repair of fixed formatting failures

The no-reasoning arm failed its primary gate: it passed 1/3 full suites, while both controls passed 3/3. Its lower latency did not preserve repair quality.

This conditional repair study uses all three distinct failed strong-model artifacts from the earlier formatting-effort panel. They come from one already exposed TOML source and test contract. The [complete Go cascade](fusion-go-repair-cascade.md) found no successful cheap repairs; this experiment narrows the question to an admitted whitespace-only failure class.

Each frozen artifact receives one cheap no-reasoning repair, one cheap medium-effort repair and one strong low-effort repair. Original task, proposed edits and public feedback are identical across arms; request bodies differ only in model and reasoning effort. Arm order follows a Latin square across the three artifacts. All nine selections precede full grading.

| Repair arm | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total repair time |
| --- | ---: | ---: | ---: | ---: |
| cheap-none | 1/3 | $0.007345 | $0.006020 | 29.881s |
| cheap-medium | 3/3 | $0.003118 | $0.007634 | 62.663s |
| strong-low | 3/3 | $0.143341 | $0.116837 | 38.100s |

The predeclared primary gate **failed**. It requires all three no-reasoning repairs to pass full tests, no higher cost on either basis than either control, at least 20% lower total repair time than cheap medium, and no higher time than strong low.

| Control | Usage-priced cost ratio | Normalized cost ratio | Repair-time ratio |
| --- | ---: | ---: | ---: |
| cheap-medium | 2.3557 | 0.7886 | 0.4769 |
| strong-low | 0.0512 | 0.0515 | 0.7843 |

| Frozen artifact | Arm | Full suite | Repair time |
| --- | --- | --- | ---: |
| v526 | cheap-none | fail | 10.317s |
| v526 | cheap-medium | pass | 23.802s |
| v526 | strong-low | pass | 11.859s |
| v527 | cheap-medium | pass | 19.948s |
| v527 | strong-low | pass | 14.229s |
| v527 | cheap-none | fail | 9.425s |
| v528 | strong-low | pass | 12.012s |
| v528 | cheap-none | pass | 10.139s |
| v528 | cheap-medium | pass | 18.914s |

## Evidence and limits

- These are three artifacts of one known source, not three independent repositories. The conditional panel does not estimate failure frequency, whole-route performance or production behavior.
- Reported cost and time cover the new repair generation and public verification only. Historical prefix generation is excluded from all three arms and is not charged again. Full grading occurs afterward.
- One reference and all three frozen public failures were rechecked before model calls, retaining their original source, tests, fixtures, import recovery and pinned runtime.
- No output or feedback is shared between new repair arms. Each receives the same pre-existing failed artifact; no hidden tests enter prompts or selection.
- Execution used 9 physical model calls and 21 native checks, costing $0.153804.
- Raw response edits, normalized import recovery, complete feedback, request identity, costs and controller selections were replayed without additional model or native calls.
- No default, deployment or pipeline qualification follows. Earlier gates remain unchanged.
- Workflow revision: `ef51dcbdd9387f548ea8c9f4cd4dc1978ff721a2`.
- Protocol SHA-256: `8aac4e2ae6923ce4f8847685455c08b7440ccf07d4fc9ed72dae023b38a34a40`.
- Result SHA-256: `6c77c8904231d8e98472a9642305799e38ac5438bfc30501d6b283f88aff6f47`.
- Raw prompts, completions and native receipts remain local. Hashes identify evidence but do not make the experiment fully publicly reproducible.
- Costs use reported token usage and pinned standard rates, not independently checked invoices. Normalization removes cache-price differences.

The cheap model is [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna); the strong model is [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol). All calls use Responses at the standard tier with an 8,192-token output cap.
