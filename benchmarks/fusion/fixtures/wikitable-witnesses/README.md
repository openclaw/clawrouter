# Two-model agreement on table answers

Give two workers the same table and question. By default each returns an arithmetic expression, a local calculator evaluates both, and the caller accepts only matching integers. The diagnostic formats ask for source coordinates so you can inspect where an answer came from.

## Run on a table

Use Python 3.10 or newer and an existing local Ollama server with two installed models. Pass the context object below on standard input. The driver returns the decision and the actual calls with token counts. The local configuration fits up to 36 data rows, 12 columns, 6,500 table characters and 7,500 bytes of serialized message content.

```sh
python3 run_local.py --first-model qwen3-coder-next:q4_K_M --peer-model qwen3-coder:30b < context.json
```

To inspect source selections, add `--format tagged` for operation-specific fields or `--format uniform` to require a column on every response. Both default to exact evidence matching. An accepted evidence match includes the agreed operation and row indices. Look these up in the original table to see what both workers counted. An accepted value match reports the integer alone because the workers may have used different rows.

For a question that explicitly names one row and one numeric column, try the [one-call source-cell check](lookup.md). For a true/false claim, use the [blinded source-evidence reader](tabfact.md). With a known small example and a larger table, [check and repair a data query](query-repair.md).

## Bring your own row witnesses

The context is an object with a question, a title (an empty string is allowed), and a rectangular table of strings. The first table row contains the column headers. Data rows and columns are numbered from one.

```sh
python3 table_witness.py context-id < context.json
python3 table_witness.py plan < first-response.json
python3 table_witness.py apply --match evidence < pair.json
```

This interface compares row operations. Capture the printed context ID at dispatch. The input to `apply` contains the original `context` and two receipts named `first` and `second`. Each receipt carries its own `attempt_id`, the `context_id` recorded for that attempt, a boolean `complete` taken from its terminal status and the model's parsed `witness`. The caller owns these receipt fields. Distinct attempt IDs allow the same checkpoint to be sampled twice. They do not establish statistical independence.

If you call workers sequentially, send just `context` and `first` to `plan`. On `request_peer`, give the second worker the original question and table, keeping the first worker's answer private. On `abstained`, return the abstention immediately. A second call can only produce an accepted pair if the first receipt is usable. The replay reports scheduled calls and recorded input and output tokens for either worker going first, across every question including unscored ones. Sequential latency was not measured.

For example, the Python entry point handles two counts over the same rows in different orders.

```python
from table_witness import context_id, select

context = {
    "question": "How many Blue teams are listed?",
    "title": "League entries",
    "table": [["Team"], ["Blue"], ["Green"], ["Blue"]],
}
key = context_id(context)
first = {"attempt_id": "call-1", "context_id": key, "complete": True,
         "witness": {"op": "count_rows", "rows": [1, 3]}}
second = {"attempt_id": "call-2", "context_id": key, "complete": True,
          "witness": {"op": "count_rows", "rows": [3, 1]}}
assert select(context, first, second, "evidence") == {"status": "accepted", "answer": 2}
```

`--match value` accepts identical executed integers. `--match evidence` additionally requires the same operation, column and row references. Order matters for subtraction. Two completed, compatible lookups can still select the wrong rows for the user's question. On disagreement or an unusable receipt, the output has `status: "abstained"`, a reason and `answer: null`. An accepted zero stays zero.

| Operation | Required operands |
| --- | --- |
| `count_rows` | Distinct row indices. Empty rows count as zero. Omit the column or use zero. |
| `read_cell` | One row and one integer column index. The cell must contain a whole number. |
| `sum_cells` | At least one row and one column. All selected cells must contain whole numbers. |
| `difference` | Two rows in one column. Subtract the second value from the first. |
| `distinct_count` | At least one row in one column. Count distinct nonempty strings after trimming outer whitespace. |

Integer cells may include a sign and properly grouped thousands commas. Duplicate row references, out-of-range coordinates, unsupported operations and unfinished responses yield no reading.

## What transferred

All 48 questions had an integer reference. Each row in this table covers all 48.

| Method | Correct | Wrong | Abstained |
| --- | ---: | ---: | ---: |
| 79.7B direct | 31 | 17 | 0 |
| 30.5B direct | 25 | 23 | 0 |
| Two checkpoints, matching arithmetic result | 17 | 0 | 31 |
| Two samples from 79.7B, matching arithmetic result | 21 | 4 | 23 |
| Two checkpoints, identical uniform row operation | 9 | 8 | 31 |
| Two checkpoints, identical tagged row operation | 9 | 10 | 29 |

At the arithmetic pair's coverage of 17, ranking single expressions by the model's mean expression-token log probability got 16 correct for the 30.5B model and 14 for the 79.7B model. The difference from the stronger control is one question. Running the large expression first would have scheduled 75 calls and used 47,214 input and 1,619 output tokens. Always calling both used 96 calls and 61,544 input and 1,791 output tokens. These conditional costs replay the recorded responses with fixed model seeds. The zero observed errors cover 17 accepted questions. When reversing dispatch order, set `--first-seed 137 --peer-seed 41` to preserve each checkpoint’s recorded seed.

On one stadium question, both tagged workers selected the three rows above the capacity threshold, added the capacities and returned 77,542. The requested count was three. Comparing the cells and operation accepted this error. The tagged format yielded more executable proposals, but ten wrong answers survived the strict pair check. See [the original stadium table](https://github.com/ppasupat/WikiTableQuestions/blob/7d455a5a707b96341ef72aff9428749d443d8aa9/csv/204-csv/440.tsv).

## Reproduce the transfer

Run the frozen comparisons offline. To recheck every retained operation against the original cells, point the verifier at a local checkout of the pinned WikiTableQuestions dataset.

```sh
python3 replay.py
python3 replay.py --verify-source /path/to/WikiTableQuestions
python3 -m unittest discover
```

The data source is the authors' 4,344-question unseen-table test split. This slice takes 48 distinct sports and entertainment tables with an original “how many” question and a complete table small enough for both local models. Cases were selected before inspecting the reference answers. Each question and table are identified by their original path, ID and content digests. References and derived benchmark observations in `observations.jsonl` are attributed to the original authors under CC BY-SA 4.0. [Pasupat and Liang dataset](https://github.com/ppasupat/WikiTableQuestions/tree/7d455a5a707b96341ef72aff9428749d443d8aa9) · [Dataset license](https://github.com/ppasupat/WikiTableQuestions/blob/7d455a5a707b96341ef72aff9428749d443d8aa9/LICENSE)

Both Q4_K_M checkpoints ran locally, with Qwen3-Coder-Next (79.7B total parameters) as the large model and Qwen3-Coder (30.5B) as the peer. The primary large-model seed was 41. The peer and repeated-large seed was 137. Temperature was 0.2, context limit 8,192 tokens. Each model received the full numbered table and question. Direct and arithmetic-expression responses had a 192-token output limit. Table operations had a 384-token limit to accommodate row lists. Two table formats were tested. The original requires one object with operation, rows and column. The later tagged union offers only the operands used by that operation. Its comparison was added after observing an invalid count format and before grading answers.

The offline replay separates correct answers, wrong answers and abstentions. For expression agreement, it also ranks single-worker answers at the same coverage using either the source-literal heuristic or mean log probability across tokens overlapping the expression string. Ties use a fixed hash of the question ID; the replay additionally gives their uniform-tie expectation. The study measures exact whole-number answers on this slice. It does not score the broader WikiTableQuestions benchmark or establish performance on live gateway traffic.
