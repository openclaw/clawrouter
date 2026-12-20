# When can a second frontier model repair a tool call?

Claude Opus 4.5 using native function calling scored 242/305 on a panel of public BFCL requests. Sending only structurally inadmissible calls to GPT-5.2 lifted it to **254/305**, with 29 extra calls. The strongest single mode, prompted Opus, scored 244. Using a different mode on the same worker for fallback scored 251. On 43 further questions with different tool-name sets, the cross-provider policy scored 24/43, exactly matching native Opus. Even an oracle choosing between both native workers could only score 24/43 there.

## What the check sees

For BFCL v4 live multiple, each request expects one call to an available function. Inspect a proposed call without executing it. Require a single declared function, every required parameter name and no undeclared names. Accept the dotted function name or an unambiguous underscore spelling used by provider adapters. Parse native object calls and prompted keyword calls. This check cannot tell whether a city, quantity or date is correct. Keep the initial model when its call is admissible. Otherwise query the second worker and switch only if its call is admissible. Count that second request even if both calls fail the check.

The source is the December 16, 2025 BFCL snapshot of GPT-5.2 and Claude Opus 4.5 in both native and prompted modes. Source results contain one inference per case and mode. Replaying the grade of the selected output preserves the publisher's evaluation. Official score files enumerate failures. The script validates file digests, complete prediction rosters, unique IDs, explicit failure flags and agreement between the failure count and the publisher's total. No model gets an extra vote from its published grade. [BFCL leaderboard](https://gorilla.cs.berkeley.edu/leaderboard.html) · [Results and official grades](https://github.com/HuanzhiMao/BFCL-Result/tree/cadd76a8dc62984e7bf15ecaf358f070bae745cc/2025-12-16) · [Task definitions](https://github.com/ShishirPatil/gorilla/blob/e5148abe62c0b399ad0a52c3e39ed45bcabd5995/berkeley-function-call-leaderboard/bfcl_eval/data/BFCL_v4_live_multiple.json)

## Matched controls

| Initial worker and policy | Original domain panel / 305 | New tool families / 43 |
| --- | ---: | ---: |
| GPT-5.2 native | 230 | 20 |
| GPT-5.2 prompted | 235 | 22 |
| Opus 4.5 native | 242 | 24 |
| Opus 4.5 prompted | 244 | 25 |
| GPT native, then Opus native | 235 | 20 |
| GPT native, then GPT prompted | 235 | 20 |
| Opus native, then GPT native | **254** | 24 |
| Opus native, then Opus prompted | 251 | 24 |
| Oracle choosing between native workers | 260 | 24 |

The original panel has 305 distinct user questions across 47 sets of declared tool names. Topics are weather, flights, hotels, restaurants, recipes, music and film. The primary GPT-to-Opus comparison tied the same-model fallback at 235. Starting from Opus, 29 extra requests produced 23 switches, 12 rescues and no harms relative to native Opus. Improvements occurred in nine tool-name sets, with at most three net rescues in any one set. Against the strongest single the paired tally was 16 wins and six losses. Against the same-mode-budget alternative of Opus followed by prompted Opus, it was seven wins and four losses.

The Opus-to-GPT run used 530,752 input and 30,618 output tokens for 334 calls. Prompted Opus alone used 558,445 input and 9,960 output tokens for 305. Provider tokenizers, output prices and extra-request latency differ. Summed archived latencies are included in the reports and do not measure current end-to-end latency.

After seeing the first results, we froze Opus-to-GPT for transfer to books, translation, unit conversion, transit, museums and related domains. Of 50 eligible additional questions, seven used tool-name sets seen in discovery. The remaining 43 covered 13 new sets. The five extra GPT calls produced two switches and zero rescues. GPT solved no case native Opus missed. A more accurate selector alone therefore cannot improve this pair's transfer score. The split was selected using visible questions and function names. It is small, comes from the same public release and shares model generations with the original panel.

## Replay

Use Python 3. Point the script at the pinned task file and the publisher's `2025-12-16` directory. It reads only the four relevant files under each of `result/` and `score/`. No requests are sent to the tools or models.

```sh
python3 replay.py /path/to/BFCL_v4_live_multiple.json /path/to/2025-12-16
python3 replay.py /path/to/BFCL_v4_live_multiple.json /path/to/2025-12-16 --transfer
python3 -m unittest -v
```

Add `--choices-only` to omit loading scores. The frozen choice digests before grading were `6fa74ecb60e5c17a490aa55777e5b0cbbe08f1fc651839220ae18d0bdeb6cbd8` and `74fb86a56f28b8c8839947042b3b2d0160b5459a2cd2eb6165131f9810a02ea8`. Both reports include totals for every direct and fallback policy. The archive does not establish the same gains for later models or real dispatched customer operations.
