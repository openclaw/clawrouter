# Repair a data calculation against a worked example

Give the caller two data-only SQLite snapshots with the same `records` table: a small example with a known answer, and the table you want to query. Qwen3-Coder-Next proposes a single SQLite query and the caller executes it on both. When the example check or full execution fails, Llama 3.3 70B receives the question, submitted SQL, expected example answer and observed example result or error. A passing revision supplies the final answer. Otherwise the caller returns the first result with its status.

```sh
cd benchmarks/fusion/fixtures/wikitable-witnesses
sqlite3 sample.sqlite 'CREATE TABLE records(points INTEGER); INSERT INTO records VALUES (4),(5);'
sqlite3 full.sqlite 'CREATE TABLE records(points INTEGER); INSERT INTO records VALUES (4),(5),(6);'
printf '%s\n' '{"question":"How many points are there in total?","type":"number","example":9}' > question.json
python3 -B query_repair.py question.json --sample sample.sqlite --full full.sqlite --receipts receipts --run-local
```

Use `--repair self` for a Qwen correction or `--repair none` for one proposed calculation. Results include the selected SQL, its local relation name, the full execution result, how many model calls the policy requires, and whether the example passed. The models run on local Ollama. The caller reads matching receipts offline by default. Live mode requires the two pinned builds for their respective stages and writes native responses, which can contain generated SQL, to the supplied directory.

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
