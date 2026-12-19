# What a model switch can cost

We inspected archived token usage for all 24 mini-SWE-agent trajectories in the eight-issue Django formatting cohort. The unit is one model call. The traces contain 381 calls, even though the benchmark produces only 24 patches. A turn-level router needs to account for the prompt history a provider can reuse when it continues a session.

| Model | Calls with cache reads / calls | Cached share of input tokens | Actual historical cost | Same tokens, all fresh input |
| --- | ---: | ---: | ---: | ---: |
| GPT-5 mini | 38 / 118 | 28.9% | $0.194224 | $0.244249 |
| Claude Opus 4.6 | 62 / 120 | 75.5% | $2.118314 | $4.933035 |
| GPT-5.2 high | 97 / 143 | 70.0% | $1.671932 | $3.187158 |
| All three | 197 / 381 |  | $3.984470 | $8.364442 |

The final column reprices the **observed inputs and outputs** with every input token charged at that same model’s fresh-input rate. It removes both read discounts and creation surcharges. A switch to a different model can change output length, subsequent turns, tariff and quality. No switches took place in these trajectories. The $4.379972 difference measures sensitivity to cache accounting; an actual routing speedup or saving requires a separate experiment. These archived charges cost nothing to replay.

## Run the meter

Use a local directory with one JSON trajectory per issue and model. [trajectories.json](trajectories.json) contains the exact issue names and SHA-256 pins. Existing captures can be reused. Each object is available from the public SWE-bench submissions bucket at

```text
https://swe-bench-submissions.s3.amazonaws.com/bash-only/<submission>/trajs/<issue>/<issue>.traj.json
```

The submission prefixes are `20260217_mini-v2.0.0_gpt-5-mini` (`mini`), `20260217_mini-v2.0.0_claude-4-6-opus` (`opus`) and `20260217_mini-v2.0.0_gpt-5-2-high` (`gpt`). Save each object as `<issue>.<model>.json`, then run `python3 meter.py "$INPUTS"`. The 24 JSON files total 3,027,428 bytes. The meter uses the Python standard library and prints aggregate metering only.

Every trace must match its digest, issue ID and declared API call count. The meter checks each reconstructed charge and each trace total against the archived amounts to within one microdollar. Required cache counts must be present even if zero. Opus reports cache creation separately; the OpenAI Responses records report cached reads within total input. The historical pricing constants are pinned in the script.

## What reaches the adviser

The same traces let us inspect the text an adviser would receive before each model call. All 24 user messages wrap the issue description and the agent's operating instructions together. Keeping a fragment of that message can preserve the issue while losing the code needed to act on it.

| Character budget | Full user message / 381 | Full issue description / 381 | Full latest tool result / 357 | Edit-line text visible at first opportunity / 35 |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0 | 15 | 205 | 3 |
| 4,000 | 0 | 347 | 303 | 10 |
| 24,000 (default) | 381 | 381 | 357 | 35 |

Run `node evidence.mjs "$INPUTS" "$PATCHES"` here with Node.js 24 or newer. Supply the cached trajectories above and the corresponding `<issue>.<model>.diff` files from the [formatting fixture](../swe-verified-django-format/). The script checks both sets of digests. It passes visible message text and tool output through the production adviser projection and prints aggregate counts. The historical runs themselves used their original model contexts.

For each trajectory we collect distinct original-line strings removed by its final patch in production Django Python files. We trim whitespace and exclude comment lines and strings shorter than 12 UTF-16 units. For each string we score the first model call at which a preceding tool result contains that literal text. A hit requires the string to survive in a projected tool result. All 35 strings had such an opportunity. Identical text in another file or a displayed diff can count. The patches supply scoring labels only. This diagnostic measures visibility on eight related issues. It does not grade the resulting answers.

### Transfer to timezone lookups

We repeated the measurement on the [two timezone issues](../swe-verified-django-timezones/) with the same three model submissions. Use the same archive URL template and submission names with the issue IDs in [timezone-trajectories.json](timezone-trajectories.json). Run `node evidence.mjs "$TIMEZONE_TRACES" "$TIMEZONE_PATCHES" timezones`. These six trajectories total 2,014,308 bytes. One mini run on issue 11138 declares 38 calls and contains 37 response records. The table covers the 158 observed calls out of 159 declared.

| Character budget | Full issue description / 158 | Full latest tool result / 151 | Edit-line text visible / 60 | Of those seen only in earlier tool results, visible / 29 |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0 | 77 | 13 | 0 |
| 4,000 | 4 | 117 | 20 | 3 |
| 24,000 | 155 | 151 | 43 | 12 |

The most recent tool reply fit on every tool turn at the default budget. All 17 lost edit-line strings occurred in earlier replies in the same batch of tool calls. Measuring only the newest reply would have missed every loss.
