# Interpret the ranking rule once, then compute on the table

The [matched repair experiment](../live-draft-repair/README.md) found that both large models struggled to produce three correctly ranked rows and their numeric values from the raw measurements. This experiment separates interpreting the requested metric from performing arithmetic on each row. The caller sends only the ranking instruction and the meanings of five numeric columns. A model returns two operands, a positive scale and a direction, or an explicit abstention. The caller computes and sorts the metric on the real data.

## Results

| Method | Explicit instructions, correct / 16 | New instructions, correct / 16 | New-instruction calls | New-instruction tokens |
| --- | ---: | ---: | ---: | ---: |
| Llama writes the complete import | 1 | 0 | 16 | 4,323 |
| Qwen writes the complete import | 0 | 0 | 16 | 5,453 |
| Llama interprets the metric, caller computes | 12 | 12 | 4 | 702 |
| Qwen interprets the metric, caller computes | 12 | 12 | 4 | 668 |
| Both interpretations must agree on the output | 12 | 12 | 8 | 1,370 |

The two-model caller settled 12/16 extracts in each cohort, all correctly. Its other four decisions per cohort were unresolved. The same three instruction families accounted for all 12 correct decisions within each cohort. The gains over direct generation came from interpreting and computing the metric. A second interpretation made different errors detectable on this sample and added no correct imports over either single interpreter.

Both models misinterpreted the two reciprocal fuel metrics. They produced different wrong values, so the agreement check abstained on all eight affected extracts. On the two out-of-scope controls, Llama returned a plausible plan for both, and Qwen abstained on the missing price field but supplied a constant plan for addition. An individually valid schema does not establish that the requested calculation is supported.

The 52-call native matrix is sealed in the published observations. A separate call to Ollama’s OpenAI-compatible endpoint exercised the public helper on a cost-per-attendee request. The returned plan ranked workshops at 4.4 and 5.0 dollars per attendee in the correct order, using 132 reported tokens. No raw rows were sent to that model.

## Comparison

- The explicit instructions reuse the 16 measured [spreadsheet imports](../live-draft-repair/observations.json). The four transfer instructions use 112 other vehicle records from the [same pinned source](https://github.com/vega/vega-datasets/blob/360675726da45d8f416ba57ffff2c0cec05c5e4b/data/cars.json). Each of the four transfer instructions recurs on four extracts. There are 32 table extracts covering 224 distinct records and eight supported instruction wordings in total.
- The transfer requests ask for horsepower per US short ton, US gallons for a 360-mile trip, horsepower per 100 cubic inches, and cubic inches per cylinder. Each model first interprets these from column descriptions. It gets no formulas, worked examples, expected rows or source data in the plan request. The direct control gets the same instruction plus the seven source rows and must return the formatted shortlist itself. Four earlier explicit instructions contain formulas in the request.
- The original and transfer lists require exactly three correct IDs in order with one-decimal values presented as instructed. A paired result counts as settled only if both models produce the same ordered IDs and displayed values. Check agreement again on each new table. The deterministic known-formula reference passed all 32 extracts.
- Two unsupported instructions request an unavailable auction-price field and addition outside the supported ratio language. Both are scored separately from the ranking tasks.
- All native calls used the installed Q4_K_M Llama 3.3 70B Instruct and Qwen3-Coder-Next (79.7B total), fixed seed, temperature zero, 4,096-token context and a 144-token output cap. The source file and model digests are pinned. No tools run model-generated code. The compiler uses the public caller helper and transports its strict response schema to Ollama. The benchmark rechecks every reused direct request hash against the previous study.

## Reproduce

Download the [pinned cars.json](https://raw.githubusercontent.com/vega/vega-datasets/360675726da45d8f416ba57ffff2c0cec05c5e4b/data/cars.json) once. The published result can be rescored without inference under Node 24+.

```sh
node report.mjs observations.json /path/to/cars.json
node --test ../../../../test/fusion-ranked-metric.test.mjs
```

For a fresh run, the local Ollama service must already have the exact weights. The private ledger contains generated answers, and its seal must match before offline scoring. A changed manifest or pending in-flight marker requires reconciliation.

```sh
node experiment.mjs acquire /path/to/cars.json /path/to/private-run
node experiment.mjs score /path/to/cars.json /path/to/private-run ../live-draft-repair/observations.json > measured.json
node report.mjs measured.json /path/to/cars.json
```

## Does a numeric unit operand fix reciprocal metrics?

The original schema represents the constant one with a null operand. A matched alternative asked for the numeric literal 1 and normalized it to the same caller plan. The model, task, column descriptions, output limit and runtime settings stayed fixed. Twenty original interpretation requests were reused by exact request hash. Thirty-six new requests cover the alternative on the ten existing briefs and both encodings on four fresh briefs. The fresh tasks use another 112 distinct records. This adds 16 tables but only four independent instruction wordings.

| Output on the 16 newest tables | Llama correct | Qwen correct | Agreements | Correct agreements |
| --- | ---: | ---: | ---: | ---: |
| Original null operand | 8 | 12 | 8 | 8 |
| Numeric 1 operand | 4 | 4 | 8 | 4 |

Both encodings missed the earlier reciprocal fuel calculations and the new 240-mile delivery calculation. On the new plain horsepower ranking, the alternative produced the same wrong displayed result on all four tables. The original correctly ranked all four for both models. The two unsupported briefs kept the same single-model accept/abstain outcomes. Across the 48 tables and 12 supported wordings, the original policy settled 32 and all 32 were correct; Qwen alone was correct on 36. The numeric variant missed its prespecified adoption criteria. Use the public null encoding.

The [new receipts and plans](unit-observations.json) reproduce through the comparison harness. Its numeric arm rejects a raw null operand before normalizing. Independent exact-arithmetic grading verified both encodings across all 48 tables. The latest 16 have no direct text-generation arm.

```sh
node unit-operands.mjs report /path/to/cars.json unit-observations.json
node --test unit-request.test.mjs
```

To repeat the 36 new model calls, use `unit-operands.mjs acquire /path/to/cars.json /path/to/private-unit-run`. Then run `unit-operands.mjs score` with the same paths. The 20 original model calls are read from the published prior fixture.
