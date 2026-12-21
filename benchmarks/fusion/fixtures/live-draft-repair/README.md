# Can a second large model repair a spreadsheet import?

A catalog analyst needs the top three vehicle records from a seven-row extract, with correctly ranked IDs and one-decimal measurements in an importable format. The source is the [Vega copy of Auto MPG](https://github.com/vega/vega-datasets/blob/360675726da45d8f416ba57ffff2c0cec05c5e4b/data/cars.json). The 16 tasks cover 112 distinct records and four different ranking formulas. The vehicle measurements come from the [UCI Auto MPG dataset](https://archive.ics.uci.edu/dataset/9/auto+mpg). The questions and import contract were written for this experiment.

Llama 3.3 70B Instruct wrote the initial 16 drafts. Every revision of a given draft saw the same source rows, draft text, and pass/fail result from the format checker. The final writer always remained Llama. The critic was either Llama or Qwen3-Coder-Next (79.7B total parameters). Both used existing local Q4_K_M weights via Ollama. The writer received critique text without a provider or model label. The independent-calculation arms gave the adviser just the original user request and asked it to calculate the answer before the writer revised the original draft.

## Results

| Route | Ranked IDs correct / 16 | Values and ranks correct / 16 | Exact format / 16 | Complete imports / 16 | Total calls | Total tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Llama original | 3 | 1 | 16 | 1 | 16 | 4,282 |
| Qwen original | 3 | 1 | 0 | 0 | 16 | 5,431 |
| Llama private revision | 4 | 1 | 16 | 1 | 32 | 9,524 |
| Llama critique → Llama revision | 5 | 1 | 16 | 1 | 48 | 16,398 |
| Qwen critique → Llama revision | 5 | 1 | 16 | 1 | 48 | 17,743 |
| Independent Llama calculation → Llama revision | 5 | 1 | 16 | 1 | 48 | 15,278 |
| Independent Qwen calculation → Llama revision | 5 | 2 | 16 | 2 | 48 | 19,705 |

Each repair total includes the cost of generating the original Llama draft. Independently calculated Qwen notes rescued one additional item (ID 7) with zero regressions against independently calculated Llama notes. Only three of the 16 independent Qwen notes finished within the 256-token allowance. The other 13 calls still consumed tokens and fell back to the direct revision. All draft-aware notes were delivered. The primary matched comparison of Qwen versus Llama critiquing the existing draft produced identical success decisions on all 16 cases.

All 16 Llama drafts looked importable, so triggering extra work only on a format failure would have left 15 wrong imports untouched. The additional independent-calculation arms were registered during initial acquisition before opening grades. This is one controlled dataset with four metric families. The shared cache contained 160 distinct native calls totaling 61,549 reported input and output tokens across all arms. The numeric-token parser correction changed zero factual, formatting or joint grades.

## What was held constant

- Each writer output was limited to 144 generated tokens, each adviser to 256. The equal-budget comparison is peer versus self advice. The direct-revision control spent one writer call. Both two-stage arms included a recheck instruction when a complete note was available. Each arm was evaluated on every admitted draft, including already-correct drafts.
- The four metrics were horsepower per 1,000 lb, fuel consumption in L/100 km, lb per horsepower, and engine displacement per cylinder. Exactly three IDs in ranked order with their values within half a displayed tenth earned factual credit. Syntax was checked separately. Both were required for joint success. Calculating and sorting the source directly gives a perfect deterministic reference on these fully specified tasks.
- The benchmark used the caller's shared draft-history projection and experiment-specific, identity-blind prompts. It used native generation with temperature zero, seed 20261221 and a 4,096-token context. There were no tool calls. A truncated adviser response was discarded and a matching direct writer request was reused. An unfinished final answer earns zero. Counts in the table are logical calls per arm. Sum the unique receipt ledger for actual calls across the experiment.
- The first grader accepted a comma as the end of a number even before three digits. Independent review found this before grades were opened. The repaired parser rejects ambiguous numeric prefixes. The public observations contain parsed IDs and values, finish reasons, token counts and digests. The private acquisition retains full text for audit. Generation inputs and scoring answers are built separately, and only the visible import syntax is checked before revision.

## Reproduce

Use Node 24+ and the [pinned input file](https://raw.githubusercontent.com/vega/vega-datasets/360675726da45d8f416ba57ffff2c0cec05c5e4b/data/cars.json). The loader verifies its Git blob ID. The published report recomputes the expected ranks and factual grades from the source rows and checks receipt references without model calls.

```sh
node --test test.mjs
node report.mjs observations.json /path/to/cars.json
```

Full acquisition needs both exact model digests on the existing default local Ollama service. Each request is cached by model, messages and generation options. The runner seals all drafts before using the format diagnostic and seals the completed ledger before offline grading. It stops on an unmatched in-flight marker; reconcile the existing call before continuing. The private run directory contains raw generated text. Keep it outside version control.

```sh
node run.mjs acquire /path/to/cars.json /path/to/private-run
node run.mjs acquire /path/to/cars.json /path/to/private-run --independent
node run.mjs score /path/to/cars.json /path/to/private-run --independent > measured.json
node report.mjs measured.json /path/to/cars.json
```
