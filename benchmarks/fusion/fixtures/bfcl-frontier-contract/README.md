# When can a second frontier model repair a tool call?

Claude Opus 4.5 using native function calling scored 242/305 on a panel of public BFCL requests. Sending only structurally inadmissible calls to GPT-5.2 lifted it to **254/305**, with 29 extra calls. The strongest single GPT/Opus mode, prompted Opus, scored 244. Using a different mode on the same worker for fallback scored 251. On 43 further questions with different tool-name sets, the cross-provider policy scored 24/43, exactly matching native Opus. Even an oracle choosing between both native workers could only score 24/43 there.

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

The original panel has 305 distinct user questions across 47 sets of declared tool names. Topics are weather, flights, hotels, restaurants, recipes, music and film. The primary GPT-to-Opus comparison tied the same-model fallback at 235. Starting from Opus, 29 extra requests produced 23 switches, 12 rescues and no harms relative to native Opus. Improvements occurred in nine tool-name sets, with at most three net rescues in any one set. Against the strongest single GPT/Opus mode the paired tally was 16 wins and six losses. Against the same-mode-budget alternative of Opus followed by prompted Opus, it was seven wins and four losses.

The Opus-to-GPT run used 530,752 input and 30,618 output tokens for 334 calls. Prompted Opus alone used 558,445 input and 9,960 output tokens for 305. Provider tokenizers, output prices and extra-request latency differ. Summed archived latencies are included in the reports and do not measure current end-to-end latency.

After seeing the first results, we froze Opus-to-GPT for transfer to books, translation, unit conversion, transit, museums and related domains. Of 50 eligible additional questions, seven used tool-name sets seen in discovery. The remaining 43 covered 13 new sets. The five extra GPT calls produced two switches and zero rescues. GPT solved no case native Opus missed. A more accurate selector alone therefore cannot improve this pair's transfer score. The split was selected using visible questions and function names. It is small, comes from the same public release and shares model generations with the original panel.

## Is the second provider the problem?

After grading the two panels, we froze a third-provider check before reading Gemini's outputs or grades. Keep native Opus as the first worker and substitute native Gemini 3 Pro Preview only on the same structural failures. This introduces a previously unseen provider on already studied tasks. The comparison does not tune the trigger.

| Delivered answer or ceiling | Discovery / 305 | Transfer / 43 |
| --- | ---: | ---: |
| Gemini alone | 248 | **29** |
| Opus with Gemini fallback | 252 | 24 |
| Opus with GPT fallback | **254** | 24 |
| Oracle choosing among all three native outputs | 277 | 30 |

Gemini could solve 22 discovery cases missed by Opus. The gate recovered ten of them with 29 extra calls; the remaining twelve Opus calls looked structurally valid. On transfer, Gemini solved six Opus misses and all six passed the Opus shape check, so the five extra calls recovered none. GPT had no rescue available on that panel. A new provider can create useful alternatives without giving the router an observable reason to request them. Across all five measured single modes, the best discovery result was Gemini's 248 and the best transfer result was its 29. Opus-to-GPT beat those by six and trailed by five, respectively.

Inspecting the six publisher failures after scoring reveals a limit of treating them all as recoverable mistakes. Five transit requests gave a month and day without a year. Opus supplied 2024 and the reference accepted 2023. The grader reported the year first in four cases. The task's 2023 dates are examples in parameter documentation. They specify the date format and do not establish the user's travel year. On the fifth, the grader reported the spelling of New York City first; its date also differed by a year. The sixth case involved the selected function. All six remain in the published score. Reproducing the reference by copying the example year would give a real booking assistant an unjustified date. [Pinned task definitions](https://github.com/ShishirPatil/gorilla/blob/e5148abe62c0b399ad0a52c3e39ed45bcabd5995/berkeley-function-call-leaderboard/bfcl_eval/data/BFCL_v4_live_multiple.json) · [Opus failure records](https://github.com/HuanzhiMao/BFCL-Result/blob/cadd76a8dc62984e7bf15ecaf358f070bae745cc/2025-12-16/score/claude-opus-4-5-20251101-FC/live/BFCL_v4_live_multiple_score.json)

Run the same commands below with `third_provider.py` to reproduce the substitution. It reads the additional Gemini native result and score files for the same release. The discovery and transfer third-provider choice digests were `bd4f3160666d7f730a467cf81e807b02533340cfed052247d6e9367c4fb4feb5` and `f5bb938b751a248eb68df33850db798cd0b460fcd8af15c111a2861495359834`.

## Replay

Use Python 3. Point the script at the pinned task file and the publisher's `2025-12-16` directory. It reads only the four relevant files under each of `result/` and `score/`. No requests are sent to the tools or models.

```sh
python3 replay.py /path/to/BFCL_v4_live_multiple.json /path/to/2025-12-16
python3 replay.py /path/to/BFCL_v4_live_multiple.json /path/to/2025-12-16 --transfer
python3 -m unittest -v
```

Add `--choices-only` to omit loading scores. The frozen choice digests before grading were `6fa74ecb60e5c17a490aa55777e5b0cbbe08f1fc651839220ae18d0bdeb6cbd8` and `74fb86a56f28b8c8839947042b3b2d0160b5459a2cd2eb6165131f9810a02ea8`. Both reports include totals for every direct and fallback policy. The archive does not establish the same gains for later models or real dispatched customer operations.
