"""Run two source-checked table workers on an existing local Ollama server."""
import argparse
import json
import sys
from urllib.request import Request, urlopen

from arithmetic import integer_result
from table_witness import Reading, abstain, compare, context_id, evaluate

def instructions(count_column, unsupported, empty_count):
    return (
        "Answer by identifying original table rows and a column to use. All row and column numbers are one-based; "
        f"headers are separate. count_rows counts distinct chosen rows, {count_column}. "
        "read_cell reads one integer cell. sum_cells sums integer cells in a column. "
        "difference subtracts the second listed cell from the first in one column. "
        "distinct_count counts distinct nonblank exact strings in a column across the selected rows. "
        f"Never repeat a row. Use {unsupported} if the answer cannot be computed in these operations. "
        f"For a valid zero count use {empty_count}. Choose only rows necessary to answer the actual question."
    )


UNIFORM_INSTRUCTIONS = instructions("with column 0", "unsupported, empty rows and column 0",
                                    "count_rows, empty rows and column 0")
TAGGED_INSTRUCTIONS = instructions("with no column field", "unsupported with no other fields",
                                   "count_rows with empty rows and no column")


def variant(operation, min_rows=0, max_rows=36):
    fields = {"op": {"type": "string", "enum": [operation]}}
    if operation != "unsupported":
        fields["rows"] = {"type": "array", "minItems": min_rows, "maxItems": max_rows,
                          "items": {"type": "integer", "minimum": 1, "maximum": 36}}
    if operation not in ("count_rows", "unsupported"):
        fields["column"] = {"type": "integer", "minimum": 1, "maximum": 12}
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


TAGGED_SCHEMA = {"oneOf": [variant("count_rows"), variant("read_cell", 1, 1), variant("sum_cells", 1),
                           variant("difference", 2, 2), variant("distinct_count", 1), variant("unsupported")]}
UNIFORM_SCHEMA = {"type": "object", "properties": {
    "op": {"type": "string", "enum": ["count_rows", "read_cell", "sum_cells", "difference", "distinct_count", "unsupported"]},
    "rows": {"type": "array", "items": {"type": "integer"}, "maxItems": 36}, "column": {"type": "integer"}},
    "required": ["op", "rows", "column"], "additionalProperties": False}
EXPRESSION_INSTRUCTIONS = (
    "Answer the table question with an arithmetic expression that evaluates to the requested integer. "
    "Use only decimal numbers, parentheses, +, -, *, /. A separate calculator evaluates the result. "
    "A single literal is allowed for a lookup. Use the supplied table."
)
EXPRESSION_SCHEMA = {"type": "object", "properties": {"expression": {"type": "string"}},
                     "required": ["expression"], "additionalProperties": False}
FORMATS = {"expression": (EXPRESSION_INSTRUCTIONS, EXPRESSION_SCHEMA), "uniform": (UNIFORM_INSTRUCTIONS, UNIFORM_SCHEMA), "tagged": (TAGGED_INSTRUCTIONS, TAGGED_SCHEMA)}
DIRECT = ("Answer the table question with the final integer using only the supplied evidence.",
          {"type": "object", "properties": {"answer": {"type": "integer"}},
           "required": ["answer"], "additionalProperties": False})


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def request_for(context, model, seed, shape):
    instructions, schema = DIRECT if shape == "direct" else FORMATS[shape]
    header, *rows = context["table"]
    if len(header) > 12 or len(rows) > 36 or len(compact(context["table"])) > 6500:
        raise ValueError("table exceeds the experiment's 12 columns, 36 data rows or 6500 characters")
    prompt = compact({"table_title": context["title"], "question": context["question"],
                      "columns": list(enumerate(header, 1)), "rows": list(enumerate(rows, 1))})
    if len(instructions.encode()) + len(prompt.encode()) > 7500:
        raise ValueError("question and serialized table exceed the local runner's input limit")
    body = {"model": model, "stream": False, "keep_alive": "10m", "format": schema,
            "options": {"num_ctx": 8192, "num_predict": 192 if shape in ("direct", "expression") else 384,
                        "temperature": 0.2, "seed": seed},
            "messages": [{"role": "system", "content": instructions}, {"role": "user", "content": prompt}]}
    if shape == "expression":
        body["logprobs"] = True
    return body


def local_chat(body):
    req = Request("http://127.0.0.1:11434/api/chat", data=compact(body).encode(),
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=360) as response:
        return json.load(response)


def completed_proposal(response, model):
    message = response.get("message")
    if (response.get("done") is not True or response.get("done_reason") != "stop" or response.get("model") != model
            or not isinstance(message, dict) or message.get("role") != "assistant"):
        return None
    try:
        return json.loads(message["content"]) if isinstance(message.get("content"), str) else None
    except ValueError:
        return None


def response_reading(response, model, table, shape):
    proposal = completed_proposal(response, model)
    if not isinstance(proposal, dict):
        return None
    if shape == "expression":
        value = integer_result(proposal["expression"]) if set(proposal) == {"expression"} else None
        return None if value is None else Reading(value, "expression", (), 0)
    if proposal.get("op") == "count_rows" and ("column" in proposal) != (shape == "uniform"):
        return None
    return evaluate(table, proposal)


def run(context, first_model, peer_model, match=None, invoke=local_chat, *, shape="expression", seeds=(41, 137)):
    key = context_id(context)
    if shape not in FORMATS:
        raise ValueError("unknown experiment format")
    if match is None:
        match = "value" if shape == "expression" else "evidence"
    if match not in ("value", "evidence") or (shape == "expression" and match != "value"):
        raise ValueError("expressions support value matching; row operations also support evidence matching")
    models = (first_model, peer_model)
    if any(not isinstance(m, str) or not m.strip() for m in models):
        raise ValueError("two installed model names are required")
    if len(seeds) != 2 or any(type(seed) is not int for seed in seeds):
        raise ValueError("expected an integer seed for each worker")
    if first_model == peer_model and seeds[0] == seeds[1]:
        raise ValueError("use distinct seeds when repeating a checkpoint")
    calls, readings = [], []
    for model, seed in zip(models, seeds):
        response = invoke(request_for(context, model, seed, shape))
        if not isinstance(response, dict):
            raise ValueError("unexpected Ollama response")
        calls.append({"model": model, "seed": seed, "input_tokens": response.get("prompt_eval_count"),
                      "output_tokens": response.get("eval_count"), "done_reason": response.get("done_reason")})
        reading = response_reading(response, model, context["table"], shape)
        if reading is None:
            return {"decision": abstain("unavailable_reading"), "calls": calls}
        readings.append(reading)
    decision = compare(*readings, match)
    result = {"decision": decision, "calls": calls}
    if match == "evidence" and decision["status"] == "accepted":
        agreed = readings[0]
        result["evidence"] = {"context_id": key, "op": agreed.operation, "rows": list(agreed.rows)}
        if agreed.column:
            result["evidence"]["column"] = agreed.column
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--first-model", required=True)
    parser.add_argument("--peer-model", required=True)
    parser.add_argument("--first-seed", type=int, default=41)
    parser.add_argument("--peer-seed", type=int, default=137)
    parser.add_argument("--match", choices=("evidence", "value"), default=None)
    parser.add_argument("--format", choices=FORMATS, default="expression")
    args = parser.parse_args()
    try:
        print(json.dumps(run(json.load(sys.stdin), args.first_model, args.peer_model, args.match,
                             shape=args.format, seeds=(args.first_seed, args.peer_seed))))
    except (OSError, ValueError, TypeError) as exc:
        parser.exit(2, f"table run failed: {exc}\n")
