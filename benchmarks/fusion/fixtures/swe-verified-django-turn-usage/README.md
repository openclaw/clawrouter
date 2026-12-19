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
