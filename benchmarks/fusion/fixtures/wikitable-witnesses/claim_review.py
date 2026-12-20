"""Verify a table claim using source cells selected by a first reader."""
import argparse
import json
import sys
from urllib.request import Request, urlopen

from table_witness import context_id, integer_cell

LLAMA = "llama3.3:70b-instruct-q4_K_M"
QWEN = "qwen3-coder-next:q4_K_M"
VOTE = {"type": "string", "enum": ["true", "false"]}
VOTE_SCHEMA = {"type": "object", "properties": {"verdict": VOTE},
               "required": ["verdict"], "additionalProperties": False}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def source_message(context):
    context_id(context)
    table = context["table"]
    if len(table) == 1:
        raise ValueError("expected at least one data row")
    return {"title": context["title"], "claim": context["question"], "columns": table[0],
            "rows": [[i, row] for i, row in enumerate(table[1:], 1)]}


def call_body(model, system, evidence, schema):
    content = compact(evidence)
    # Leave room for the chat template and completion in the 8K benchmark context.
    if len(system.encode()) + len(content.encode()) > 7600:
        raise ValueError("table evidence exceeds the 7600-byte local prompt limit")
    return {"model": model, "messages": [{"role": "system", "content": system},
            {"role": "user", "content": content}], "format": schema, "stream": False,
            "keep_alive": "3m", "options": {"temperature": 0, "seed": 431, "num_predict": 128, "num_ctx": 8192}}


def first_request(context, model):
    source = source_message(context)
    n, width = len(source["rows"]), len(source["columns"])
    schema = {"type": "object", "properties": {"rows": {"type": "array",
              "items": {"type": "integer", "minimum": 1, "maximum": n}, "maxItems": 3},
              "column": {"type": "integer", "minimum": 1, "maximum": width}, "verdict": VOTE},
              "required": ["rows", "column", "verdict"], "additionalProperties": False}
    return call_body(model, "Check whether the table supports the claim. Select up to three useful row IDs "
                     "and one column (numbered from 1, left to right) to audit the claim. Then give your verdict.",
                     source, schema)


def cell_evidence(context, selection):
    table = context["table"]
    if not isinstance(selection, dict):
        return None
    rows, col = selection.get("rows"), selection.get("column")
    if (not isinstance(rows, list) or len(rows) > 3 or
            any(type(i) is not int or not 1 <= i < len(table) for i in rows) or
            len(set(rows)) != len(rows) or type(col) is not int or not 1 <= col <= len(table[0])):
        return None
    values = [row[col - 1] for row in table[1:]]
    result = {"selected_rows": [[i, table[i]] for i in sorted(rows)],
              "column_number": col, "column_name": table[0][col - 1], "data_rows": len(values),
              "distinct_nonempty_literals": len({v for v in values if v.strip()})}
    nums = [integer_cell(v) for v in values]
    if nums and None not in nums:
        for name, value in [("min", min(nums)), ("max", max(nums))]:
            result[name] = {"value": value, "row_ids": [i for i, n in enumerate(nums, 1) if n == value]}
        result["sum"] = sum(nums)
    return result


def all_column_evidence(context):
    columns = []
    for col in range(1, len(context["table"][0]) + 1):
        summary = cell_evidence(context, {"rows": [], "column": col})
        columns.append({k: v for k, v in summary.items() if k not in ("data_rows", "selected_rows")})
    return {"data_rows": len(context["table"]) - 1, "columns": columns}


def final_request(context, evidence, model):
    payload = {**source_message(context), "audit": evidence}
    return call_body(model, "Decide if the table supports the claim. The audit highlights source rows and "
                     "column statistics; its selection may be incomplete or irrelevant. Check the full table. "
                     "Answer true if the claim is supported and false otherwise.", payload, VOTE_SCHEMA)


def invoke(body):
    request = Request("http://127.0.0.1:11434/api/chat", data=compact(body).encode(),
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=300) as response:
        return json.load(response)


def parsed(response, model):
    if response.get("model") != model or response.get("error"):
        raise ValueError("unexpected native response model or error")
    msg = response.get("message")
    if (response.get("done") is True and response.get("done_reason") == "stop" and
            isinstance(msg, dict) and msg.get("role") == "assistant" and isinstance(msg.get("content"), str)):
        try:
            value = json.loads(msg["content"])
        except ValueError:
            return {}
        if isinstance(value, dict):
            return value
    return {}


def verdict(value, *, scout=False):
    fields = {"rows", "column", "verdict"} if scout else {"verdict"}
    if set(value) != fields:
        return None
    vote = value.get("verdict")
    return vote if vote in ("true", "false") else None


def review(context, scout, reader, send=invoke, *, all_columns=False):
    if scout is None:
        source_message(context)
        audit = all_column_evidence(context) if all_columns else None
        final = parsed(send(final_request(context, audit, reader)), reader)
        return {"first": None, "audit": audit, "final": verdict(final)}
    first = parsed(send(first_request(context, scout)), scout)
    audit = cell_evidence(context, first)
    final = parsed(send(final_request(context, audit, reader)), reader)
    return {"first": verdict(first, scout=True), "audit": audit, "final": verdict(final)}


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    mode = args.add_mutually_exclusive_group()
    mode.add_argument("--scout", default=QWEN)
    mode.add_argument("--reader-only", action="store_true", help="one call with the full table and a null audit")
    mode.add_argument("--column-stats", action="store_true", help="one call with statistics for every column")
    args.add_argument("--reader", default=LLAMA)
    opts = args.parse_args()
    scout = None if opts.reader_only or opts.column_stats else opts.scout
    try:
        print(compact(review(json.load(sys.stdin), scout, opts.reader, all_columns=opts.column_stats)))
    except (OSError, ValueError) as exc:
        args.exit(2, f"table review failed: {exc}\n")
