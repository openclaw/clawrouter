# Who should select the source evidence?

A first reader selects up to three rows and one column from the caller's table. A second reader receives the original claim and full table, along with a locally computed audit. The audit repeats the selected source rows, counts distinct nonempty literal values in the entire column and, for integer-only columns, reports the sum and extrema with tied row IDs. It carries none of the first reader's answer or reasoning. Source values are verifiable against the table. Choosing relevant coordinates and interpreting the claim remain model decisions.

Run against installed models using a local Ollama server. The first row of the table holds column names. Data row IDs and column numbers start at one.

```sh
cd benchmarks/fusion/fixtures/wikitable-witnesses
printf '%s\n' '{"title":"Scores","question":"Two players tied on points.","table":[["Player","Points"],["A","3"],["B","3"]]}' |
  python3 -B claim_review.py --scout qwen3-coder-next:q4_K_M --reader llama3.3:70b-instruct-q4_K_M
```

Pass `--reader-only` to run the same final reader once with the original table and a null audit. Pass `--column-stats` for one call with statistics from every column.

The response includes the scout verdict, computed audit and final verdict. A malformed or unfinished selection yields a null audit, and the final reader still receives the whole table. A malformed or unfinished verdict yields null. A transport or model identity error fails the request. The caller bounds each rendered input to 7,600 UTF-8 bytes for an 8K context window.

## Experiment

The [TabFact release](https://github.com/wenhuchen/Table-Fact-Checking/tree/2ab782ba42b5808076ac91fec846473aa5315a79) includes human positive/negative contrast pairs. We selected 24 distinct sports and entertainment pages from its test split using a frozen hash over unordered claim texts and the table ID. Selection requires a page title matching the topic screen, a rectangular table with 2–27 data rows, 2–12 columns, serialized length at most 3,800 characters, and claims of at most 240 characters. Each model sees one claim at a time, the page title and the original table. No contrast partner, condition label or expected answer enters the model input.

Llama 3.3 70B (dense) and Qwen3-Coder-Next (79.7B total, approximately 3B active) each selected evidence and independently returned a verdict on all 48 claims. Llama then answered with its own evidence, with Qwen's evidence with an empty audit, or with statistics for all columns. The last control was added before opening the labels after reviewing [TableRouter](https://arxiv.org/abs/2611.32006). Both evidence conditions use identical final instructions and anonymous source content. A request with the exact same model and complete body is run once and charged at full native token and time cost to each policy that uses it. Invalid verdicts score as incorrect. The primary test counts pages for which both claims are correct and evaluates the discordant page counts using a two-sided exact sign test.

## Reproduce

Run these commands in this fixture directory. Source JSON and table files are fetched individually from the pinned dataset on the first sample or label pass. Use an empty private cache directory for a fresh run. The label pass checks the frozen case digest and replays all six stage receipts offline before consulting the collected source labels. Inference requires the two pinned model builds. Source downloads and live prediction use POSIX file locks. The default prediction command replays existing native receipts offline; `--run-local` enables new calls for missing requests.

```sh
python3 -B tabfact_sample.py "$cache" > cases.json
python3 -B tabfact_bench.py predict cases.json "$cache/calls" --run-local > predictions.json
python3 -B tabfact_bench.py label cases.json predictions.json "$cache" "$cache/calls" > observed.json
python3 -B tabfact_bench.py score observed.json
```

The frozen cases JSON SHA-256 including its final newline is `b7daad47cc7fd2bf5b6bd5f7cbeeaf04e96ef3b5c0a6b7a0cc915855dedd3f21`. Both local GGUF builds used Q4_K_M and Ollama 0.40.18. The Llama manifest digest was `a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa` and Qwen's was `ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074`. Public benchmark exposure, the small topic-filtered sample and shared training sources limit transfer. These are exploratory workflows for local benchmark operators.
