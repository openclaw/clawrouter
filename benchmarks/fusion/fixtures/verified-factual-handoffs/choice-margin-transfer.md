# Can a generated choice margin identify when Llama will help?

We froze a policy on 96 development passages, then tested 96 previously unused passages from 48 other ambiguous names. Qwen3-Coder-Next read eight candidates in reverse presentation order. Its generated JSON label supplied a token margin. Llama 3.3 70B provided the dense reading. Four batches of 24 preserved a fixed budget for each comparison.

| Held policy | Correct / 96 | Qwen reads | Llama reads | Tokens |
| --- | ---: | ---: | ---: | ---: |
| Qwen alone | 63 | 96 | 0 | 21,321 |
| Llama / eight titles | 75 | 0 | 96 | 20,962 |
| Llama / adaptive width | 76 | 0 | 96 | 21,972 |
| Escalate disagreements | 73 | 96 | 50 | 32,329 |
| Fitted gain / matched budget | 73 | 96 | 50 | 32,329 |
| Smallest margin / matched budget | 74 | 96 | 50 | 32,028 |
| Retrieval depth / matched budget | 73 | 96 | 50 | 32,329 |
| Fitted gain / six per batch | 72 | 96 | 24 | 26,369 |
| Smallest margin / six per batch | 73 | 96 | 24 | 26,392 |
| Retrieval depth / six per batch | 71 | 96 | 24 | 26,411 |
| Reserve wider-risk slots / eight titles | 69 | 74 | 24 | 21,670 |
| Reserve wider-risk slots / twelve titles | 70 | 74 | 24 | 22,680 |

The primary fitted policy ranks every retrieval disagreement ahead of every agreement. With one dense read available per disagreement it therefore makes exactly the same choices as the existing handoff. Requesting Qwen token scores did not change any of the 96 development responses. On transfer the signal kinds were 91 exact, 5 invalid. The chosen token's log probability was zero on 0 packets.

Margin alone versus retrieval agreement at matched budget yielded 1 rescue and 0 harms (name-paired sign-test p=1.000).
Fitted gain versus retrieval depth at six reads per batch yielded 2 rescues and 1 harm (name-paired sign-test p=1.000).
Reserving wider-risk packets versus fitted gain at six reads per batch yielded 5 rescues and 7 harms (name-paired sign-test p=0.774).
Wider versus narrow evidence on the identical reserved packets yielded 3 rescues and 2 harms (name-paired sign-test p=1.000).

At six slots per batch, uniform allocation had expected score 66.00/96. A reference-aware allocator using the same two narrow reads could score at most 77/96 at that budget. Both narrow readers missed 19 passages.

We specified the tight budget after inspecting the development fit and specified the reservation comparison during timing, before examining held answers. The secondary reservation policy spends up to six slots first on packets with lexical winners in ranks 9–12. Earlier qualifying rank and stable request identity break ties. It can skip Qwen entirely for reserved packets. The fitted allocator spends any remaining slots among the other packets. It spent 22 of the 24 dense slots on that reservation. Its narrow control reserves the exact same cases and changes only the menu shown to Llama. Token counts for these secondary policies are reconstructed from actual reads.

## Measured CLI completion

| Block | Run order | Fitted handoff (s) | Direct adaptive Llama (s) | Fitted dense reads |
| ---: | --- | ---: | ---: | ---: |
| 1 | margin, direct | 29.52 | 33.06 | 11 |
| 2 | direct, margin | 60.57 | 43.02 | 13 |
| 3 | direct, margin | 78.50 | 105.29 | 14 |
| 4 | margin, direct | 79.35 | 71.84 | 12 |

Total batch completion was 247.94 s for the fitted handoff and 253.21 s for direct adaptive-width Llama on one 128 GiB Apple M5 Max. This includes process startup, model loading and journal writes. Each arm had a fresh journal, with no warm-up. The six-slot and reservation policies were evaluated by replay and have no measured latency here.

Shared dense prompts were independently read 36 times across the arms and differed on 0 decoded choices. The matched-budget reconstruction uses the fitted arm's own dense observation when available. The direct baseline always retains its actual observation. Completing all counterfactuals required 8 additional eight-title Llama calls.

## Reproduce

Use the pinned ShadowLink source and the two advertised local model hashes. Start a fresh capture directory for timing. After collecting the eight trials, replay with the original measurement seal. The supplementary runner verifies the complete timing replay and its policy digest before any new request.

```sh
python3 -B margin_trials.py replay /path/to/source-cache /path/to/source-cache/choice-margin-trials-v1 --expect-sha256 96fcc8651c55b4a0b80693c7481c91bfa65d5d57c8023159ef4a07d588c2ee53
python3 -B margin_transfer.py replay /path/to/source-cache /path/to/choice-margin-supplement-v1.jsonl --expect-sha256 9b44d7e17f277bdc0b8abdbfad48d0ac251b7167791f186e1d4e4d43f9c83aa0
```

[How to run the packet CLI](resolve-entity.md) · [Complete paired outcomes](choice-margin-transfer-results.json) · [Timed trials](choice-margin-trials-results.json)

To measure another local host under the same frozen policy, save the new campaign's timing report and use it when scoring that campaign. Use a fresh directory and supplementary journal.

```sh
python3 -B margin_trials.py acquire /path/to/source-cache /path/to/new-trials > my-trials.json
python3 -B margin_transfer.py acquire /path/to/source-cache /path/to/new-supplement.jsonl --trials-directory /path/to/new-trials --trials-report my-trials.json
```
