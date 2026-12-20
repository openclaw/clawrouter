# Repair a data calculation against a worked example

Give the caller two data-only SQLite snapshots with the same `records` table: a small example with a known answer, and the table you want to query. Qwen3-Coder-Next proposes a single SQLite query and the caller executes it on both. When the example check or full execution fails, Llama 3.3 70B receives the question, submitted SQL, expected example answer and observed example result or error. A passing revision supplies the final answer. Otherwise the caller returns the first result with its status.

```sh
cd benchmarks/fusion/fixtures/wikitable-witnesses
sqlite3 sample.sqlite 'CREATE TABLE records(points INTEGER); INSERT INTO records VALUES (4),(5);'
sqlite3 full.sqlite 'CREATE TABLE records(points INTEGER); INSERT INTO records VALUES (4),(5),(6);'
printf '%s\n' '{"question":"How many points are there in total?","type":"number","example":9}' > question.json
python3 -B query_repair.py question.json --sample sample.sqlite --full full.sqlite --receipts receipts --run-local
```

Use `--repair self` for a Qwen correction, `--repair independent` for a fresh Llama solution without seeing the failed SQL, or `--repair none` for one proposed calculation. Results include the selected SQL, its local relation name, the full execution result, how many model calls the policy requires, and whether the example passed. The models run on local Ollama. The caller reads matching receipts offline by default. Live mode requires the two pinned builds for their respective stages and writes native responses, which can contain generated SQL, to the supplied directory.

The question's type can be `number`, `boolean`, `category`, `list[number]` or `list[category]`. Queries return one column. List results are compared without regard to order and retain duplicate counts. Numeric comparison truncates to two decimal places. A valid missing result is distinct from an execution error. Passing one example can still select an incorrect full-table result.

The caller gives the models the table sizes, column types and up to three short non-null examples per column from the first 20 sample rows. It uses read-only connections to the original files. In this single-table interface a query can call its input `records` or use one local relation name. When SQLite reports one plain unresolved name, the caller binds it to the same source in both snapshots and executes the unchanged SQL. Queries are bounded to one result column, 1,024 list items, 32 KiB of serialized answer and a SQLite instruction budget. The runner supports a selected set of aggregate, date, window and string functions.

## Reproduce the DataBench study

The [pinned DataBench release](https://huggingface.co/datasets/cardiffnlp/databench/tree/e75d53add267d2f9cfa32efd65ad77f0807adfad) supplies human questions with separate answers for a 20-row sample and full table. All policies receive the sample target up front; it represents a test the caller already owns. The held-out full target only enters grading. The initial and confirmation blocks each take two questions of each of the five answer types from three disjoint datasets using a fixed hash ordering. The initial tables contain football players, roller coasters and Billboard songs. Confirmation uses IMDb, Olympic athletes and Pokémon. Full tables range from 1,072 to 271,116 rows. Both snapshots expose the entire author-provided sample schema. No per-question column annotations enter the model input.

The primary comparison is cross-family vs same-family repair on the 30 confirmation questions. A third two-stage policy independently asks Llama on the same trigger and accepts its full answer only if it passes the same example. Fixed Qwen and Llama one-call runs and copying the example target give additional baselines. The replay also reports questions where the sample and full answers differ. Per-policy usage charges every call on the chosen path; generating all controls in an experiment costs more than serving one policy.

The bundled projections can be scored with Python 3.11 or later and its standard library. Preparing or rechecking sources requires PyArrow (the study used 23.0.1). Preparation verifies the 18 pinned Parquet files and compares every projected source row with its SQLite snapshot. Native receipts from the original run are required for exact verification; a new local replication can generate its own.

```sh
python3 -B databench_review.py score
python3 -B databench_source.py "$cache" --fetch > cases.json
python3 -B databench_review.py predict --root "$cache" --receipts "$cache/calls" --run-local > predictions.json
python3 -B databench_review.py grade --root "$cache" --receipts "$cache/calls" --predictions predictions.json > observations.json
python3 -B databench_review.py score --observations observations.json
python3 -B databench_review.py verify --root "$cache" --receipts "$original_receipts"
```

## Results on two disjoint groups of tables

Both direct models scored **18/30** on confirmation. Giving Qwen’s failing SQL and execution feedback to Llama scored **18/30**. Letting Qwen correct itself and letting Llama work independently each scored **19/30**, recovering different questions. All second-call policies used 38 logical calls on this split. These outcomes cover just three confirmation tables. They apply to callers with a reviewed example for the same calculation.

| Query policy | Initial correct / 30 | Confirmation correct / 30 | Confirmation calls | Input / output tokens |
| --- | ---: | ---: | ---: | ---: |
| Copy the supplied example answer | 4 | 4 | 0 | 0 / 0 |
| Qwen3-Coder-Next, 79.7B total | 24 | 18 | 30 | 10,897 / 1,193 |
| Llama 3.3 70B | 25 | 18 | 30 | 10,055 / 1,488 |
| Qwen repairs its own SQL | 24 | 19 | 38 | 14,516 / 1,756 |
| Llama repairs Qwen’s SQL | 24 | 18 | 38 | 14,279 / 1,750 |
| Independent Llama fallback | 25 | 19 | 38 | 13,579 / 1,684 |

Of 26 confirmation questions whose true answer changed from sample to full table, the fixed models and peer repair each scored 15, self-repair and independent fallback each scored 16. The peer produced two acceptable example repairs across eight triggers, with zero full-target rescues and zero harms versus Qwen. Six untriggered example passes were wrong on the full table. Both direct models missed ten confirmation questions, and each alone solved two that the other missed. Even perfect selection between their original queries could only reach 20/30.

| Confirmation table | Qwen | Llama | Self-repair | Informed peer | Independent fallback |
| --- | ---: | ---: | ---: | ---: | ---: |
| IMDb | 5 | 5 | 5 | 5 | 6 |
| Olympic athletes | 4 | 5 | 5 | 4 | 4 |
| Pokémon | 9 | 8 | 9 | 9 | 9 |

The self-repair added a missing `IS NOT NULL` filter. Both direct programs had counted unknown height as one of the most common heights. Qwen’s revised query returned the three recorded values 180, 170 and 178 on the full table. The independent fallback’s IMDb point has a different interpretation. The released answer of **650** counts distinct language-field strings in exact-USA rows. Splitting comma-separated values in those same rows yields 135 distinct nonempty tokens, including the literal marker `None`. Even on the supplied sample the released answer is three field strings covering four language tokens. This point demonstrates agreement with the supplied example and reference. It does not establish an accurate count of individual languages.

The experiment produced 144 distinct native study responses (60 independent generations per model and 12 matched repair prompts per model). There were 59 additional completed responses from qualifying the caller’s table-name binding and one interrupted dispatch without a receipt. All calls ran on existing local weights. Each final query was re-executed after correcting the caller’s handling of named input views and aggregate reads; all 60 original Qwen triggers were preserved. The audited predictions were sealed before reading full reference answers. The [authors’ pinned comparator](https://github.com/jorses/databench_eval/blob/f8f21a48d247febc648f0cad851c225ef895dbdf/src/databench_eval/eval.py) agreed on every selected full-table grade across the five model policies. Its sample comparison rejected four stage outputs accepted by our typed comparator, both models on two roller-coaster lists with escaped quotation marks. Changing the gate would require different repair requests. The reported policy uses the frozen typed comparison.
