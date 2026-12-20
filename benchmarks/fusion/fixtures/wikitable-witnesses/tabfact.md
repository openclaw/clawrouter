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

Run these commands in this fixture directory. Source JSON and table files are fetched individually from the pinned dataset on the first sample or label pass. Use an empty private cache directory for a fresh run. The label pass checks the frozen case digest and replays all six stage receipts offline before consulting the released contrast labels and raw annotations. Inference requires the two pinned model builds. Source downloads and live prediction use POSIX file locks. The default prediction command replays existing native receipts offline; `--run-local` enables new calls for missing requests.

```sh
python3 -B tabfact_sample.py "$cache" > cases.json
python3 -B tabfact_bench.py predict cases.json "$cache/calls" --run-local > predictions.json
python3 -B tabfact_bench.py label cases.json predictions.json "$cache" "$cache/calls" > observed.json
python3 -B tabfact_bench.py score observed.json
```

The frozen cases JSON SHA-256 including its final newline is `b7daad47cc7fd2bf5b6bd5f7cbeeaf04e96ef3b5c0a6b7a0cc915855dedd3f21`. Both local GGUF builds used Q4_K_M and Ollama 0.40.18. The Llama manifest digest was `a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa` and Qwen's was `ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074`. Public benchmark exposure, the small topic-filtered sample and shared training sources limit transfer. These are exploratory workflows for local benchmark operators.

## Results on the frozen pages

| Policy | Correct claims / 48 | Both correct / 24 pages | Native input / output tokens |
| --- | ---: | ---: | ---: |
| Qwen scout verdict | 37 | 14 | 28,521 / 899 |
| Llama scout verdict | 36 | 12 | 25,439 / 1,236 |
| Llama reader, table only | 37 | 14 | 25,775 / 436 |
| Llama reader, statistics for every column | 39 | 15 | 33,091 / 437 |
| Llama-selected evidence → Llama reader | 36 | 13 | 56,083 / 1,670 |
| Qwen-selected evidence → Llama reader | 36 | 13 | 58,722 / 1,333 |

The two evidence selectors solved exactly the same 13 complete pairs. On individual claims, changing from self to peer selection rescued two and harmed two. The scouts agreed on 35 initial verdicts, including five shared errors. At least one scout was right on 43/48. Compared with the same one-call reader given a null audit, whole-column statistics rescued three claims and harmed one (two complete pages rescued, one harmed). These discordances are too few to establish a transferable advantage.

The release puts the positive claim first and the negative claim second in each pair. The planned verbatim join to separately stored crowdsourced annotations succeeded for 18 claims. A further 17 matched on word and punctuation tokens allowing spacing and a single final period. Every match corroborated the contrast label. The other 13 claims retain their pair-file labels. No claim or model response was replaced. On the 15 pages with both labels corroborated, table-only and whole-column readers each solved eight complete pairs (22 and 23 of 30 claims). Both two-model and self-review workflows solved six (21 and 20 claims respectively).

All 272 distinct study calls completed, using 164,585 native input tokens and 3,733 output tokens. Six logical stages per claim reuse 16 byte-identical final requests where both scouts chose the same evidence. The statistics control used 28% more input tokens than the null audit. Its requests followed the null-audit requests on the same local server, so warm-prefix reuse can affect observed timings. Native durations in the replay describe this run and do not establish a latency advantage. The first four stages' model digests were observed at run boundaries and during inference. The two single-reader controls also checked the digest around each new call.

Run the following for the full scores and separately corroborated subset without downloading tables or running models.

```sh
python3 -B tabfact_bench.py score tabfact-observations.json
```

## Fresh-page confirmation

The second block excludes all 24 original page titles. Both contrast labels on every selected page must match the authors' raw annotations under the same token rule. Candidate pairs are ordered by a new salted hash of their table ID and unordered claim texts. The source selector takes one pair per page, retaining the first 24 eligible titles. It allows 2–60 data rows, 2–12 columns, serialized tables up to 5,000 characters and claims up to 240 characters. It checks the prompt byte limit for every audit mode. The resulting 24 tables span 5–28 data rows. The blinded case manifest SHA-256 is `ce12dbfd9111f3a75fd8f45e4f77b3f875603652198f68a5d0836fdaf86b9051`.

The primary comparison freezes the one-call full-column and null-audit readers. A third condition gives the same reader Qwen-selected evidence. Qwen's scout verdict is also scored as a standalone control. All three final policies run on every claim. Each of their six possible execution orders runs eight times. Cost accounting charges the scout to each two-call workflow. The original model digests, request instructions, source release and decoding settings are identical.

From this directory, score the published outcomes offline, verify the published native receipts against their sources, or replicate with fresh local calls. Replication uses pinned installed models and reuses any matching receipts in the selected cache.

```sh
python3 -B tabfact_transfer.py score
python3 -B tabfact_transfer.py verify --sources "$cache" --receipts "$receipts"
python3 -B tabfact_transfer.py replicate --sources "$cache" --receipts "$new_receipts"
```

| Policy | Correct claims / 48 | Both correct / 24 pages | Native input / output tokens |
| --- | ---: | ---: | ---: |
| Qwen scout verdict | 35 | 11 | 24,430 / 957 |
| Llama reader, table only | 34 | 11 | 22,121 / 430 |
| Llama reader, statistics for every column | 34 | 11 | 29,647 / 428 |
| Qwen-selected evidence → Llama reader | 33 | 10 | 51,406 / 1,386 |

Whole-column statistics rescued three claims and harmed three relative to the table alone. They rescued one complete page and harmed one (paired exact p=1). The first block's two-claim lead did not replicate. Statistics cost 34% more prompt tokens than the table-only control here. Against the two-model workflow they rescued three claims and harmed two (two complete pages gained, one lost). All 192 distinct native calls completed. Both labels on all 24 pages were corroborated. The current results favor using one reader on this workload; accuracy on larger tables or other domains remains open.
