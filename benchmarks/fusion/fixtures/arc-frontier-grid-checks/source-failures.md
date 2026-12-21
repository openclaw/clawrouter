# How much does a fallback recover after a large model misses the output contract?

GPT-5 solved 224 of 419 boards in the 400-puzzle ARC-AGI-1 archive. It lacked a valid grid for 19 boards on 19 puzzles. Asking Claude Sonnet 4 for those puzzles and filling only missing boards scored **228/419**. All four rescues occurred on puzzles where both models returned text. GPT-5's puzzle-balanced score rose from 52.125% to 53.125%. Nineteen additional provider requests increased the recorded source cost from $52.597 to $53.426. Delivering a valid grid still provides no guarantee that it is correct.

| Lead → fallback | All boards, lead → cascade | Extra requests | Both returned text, lead → cascade | Exact gains on paired text responses |
| --- | ---: | ---: | ---: | ---: |
| GPT-5 → Claude Sonnet 4 | 224 → 228 / 419 | 19 | 224 → 228 / 415 | 4 |
| GPT-5 → Qwen 235B | 224 → 226 / 419 | 19 | 213 → 214 / 370 | 1 |
| Qwen 235B → GPT-5 | 112 → 152 / 419 | 110 | 111 → 140 / 370 | 29 |

The two GPT-led directions were added after the initial Qwen-led screen. The policy asks for a fallback when any board lacks a valid prediction. Keep every valid lead board at its original position, and fill only missing slots with a valid fallback board. A failed fallback leaves the slot unresolved. None of the routes displaced a correct board. A request can contain more than one board. The table includes every puzzle, even when a collector returned an error. The matched-text columns exclude a puzzle if either member of that particular pair had a collector error or an empty raw reply. [Results and recorded usage](source-failures.json)

## Why 117 Qwen grids were missing

The archive contains 400 request records per model. All prediction lists had the expected board count, and all strict schema rejections were null slots. Forty-two Qwen records carried a collector retry/JSON decoding error and zero recorded usage and price. Those account for 46 of its 117 missing boards. The remaining 71 nulls occurred on nonempty replies. Whether the provider ran inference behind a collector error is unknown. GPT had four empty replies with zero generated tokens and 15 more missing boards on nonempty replies. Claude returned text for all 400 puzzles and had seven null boards.

A separate parser check accepted a response only when one board was requested, the upstream prediction was null and the entire raw text was rectangular JSON rows of exact integers between zero and nine. Exactly one GPT reply qualified. The recovered grid was wrong. Deliverability increased by one without changing accuracy. Sources and prices are historical. No request was replayed against a provider. [Pinned source and coverage](cell-repair.md)

```sh
python3 source_failures.py "$ARC1"
python3 -m unittest discover -p 'test_source_failures.py'
```
