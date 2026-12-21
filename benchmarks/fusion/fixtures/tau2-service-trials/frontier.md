# Stronger readers against three tries by the same model

Four-trial releases from Qwen3.5-397B-A17B thinking, GPT-5.2 high and Claude Opus 4.5 high supply the matched repeat control. A heterogeneous panel scored **84.94%** on 83 held retail tasks. Three Qwen attempts scored **89.46%**. On 42 held airline tasks, the mixed panel scored **83.93%** and three Opus attempts scored **87.50%**.

| Domain | Single Qwen / GPT / Opus | Three Qwen / GPT / Opus | Mixed | First model chosen on calibration |
| --- | --- | --- | ---: | --- |
| Retail | 84.34 / 81.93 / 76.51% | 89.46 / 88.25 / 82.83% | 84.94% | Opus |
| Airline | 83.93 / 83.33 / 85.12% | 85.71 / 86.90 / 87.50% | 83.93% | GPT |

On retail the panel gained 2.11 points against three attempts by its own initial reader, but fell 4.52 points behind three Qwen attempts (paired task interval −10.24 to +0.90). On airline it lost 2.98 points against its own GPT repeat arm and 3.57 points against the Opus repeat arm (−7.14 to −0.60). The table identifies the strongest held system retrospectively. Each primary model and peer order were selected on the corresponding 31 or eight calibration tasks before measuring held performance.

The primary comparison uses four cyclic rotations per task, with identical trial indices and the same first run in each matched contrast. A sensitivity check uses **all 24 ordered assignments of three distinct trials** from the four at hand. In that analysis the retail mixed score was 84.34% against Qwen repeats at 90.16%, and the airline mixed score was 83.93% against Opus repeats at 87.10%. The additional assignments reuse the same four observations per model. Uncertainty is estimated over tasks.

The selector preserves its full-panel choice after 795/996 retail and 412/504 airline simulations. All recorded Qwen agent prices are zero and are treated as missing. The report gives complete token counts, user simulator costs and a subtotal for priced agents, leaving mixed agent totals unknown. Different tokenizers, prices and dialogue lengths preclude a matched-dollar interpretation.

## Source qualification

The public bulk files are named in Sierra's submissions for [Qwen](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/web/leaderboard/public/submissions/qwen3.5-397b-a17b-think_sierra_2026-03-02/submission.json), [GPT](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/web/leaderboard/public/submissions/gpt-5-2_sierra_2026-02-26/submission.json) and [Opus](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/web/leaderboard/public/submissions/claude-opus-4-5_sierra_2026-02-26/submission.json). The [download manifest](frontier-files.json) pins the bytes actually evaluated by SHA-256. The release was selected using the public aggregate leaderboard. It reuses the original benchmark task IDs with newer checkpoints and a GPT-5.2 simulated user. Task definitions, exposed policy, simulator settings, seed map and run limits were checked across all three systems within each domain. GPT and Opus identify the same evaluator commit. Qwen reports its commit as unknown, so exact evaluator parity remains unverified. Scores measure the selected sandbox dialogue and its environment, with the [same proposal and scoring rules](README.md) as the paper archive.

Place the six manifest JSON files under CACHE with the listed filenames and run:

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/frontier.py CACHE
```
