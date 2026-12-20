"""Check a proposed SQLite data calculation on a caller-supplied worked example."""
import argparse
import ast
from contextlib import closing, nullcontext
import json
import math
import re
from pathlib import Path
import sqlite3
import sys

from claim_review import LLAMA, QWEN, call_body, compact
from native_generation import native_generation
from tabfact_sample import cache_writer

TYPES = {"boolean", "number", "category", "list[category]", "list[number]"}
FORMAT = {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"],
          "additionalProperties": False}
SYSTEM = ("Write one read-only SQLite SELECT (WITH is allowed) answering the question generally over the table records. "
          "Use double quotes around column identifiers. The same query must work on the example and on the full table. "
          "The supplied example answer is a test case; never use it as a constant answer. Return exactly one column. "
          "For lists return one result per row, for booleans return 1 or 0. Use ordinary SQLite built-ins.")
FUNCTIONS = set(("abs avg cast coalesce count date datetime dense_rank first_value floor glob group_concat ifnull iif "
                 "instr julianday lag last_value lead length like lower ltrim max min nullif rank replace round "
                 "row_number rtrim strftime substr substring sum time total trim typeof upper").split())


def request(case, model, feedback=None):
    if case["type"] not in TYPES:
        raise ValueError("unsupported answer type")
    payload = {k: case[k] for k in ("question", "type", "example", "schema", "rows", "sample_rows")}
    instruction = SYSTEM
    if feedback is not None:
        payload["previous_attempt"] = feedback
        instruction += " Diagnose the previous attempt and return a corrected general query."
    body = call_body(model, instruction, payload, FORMAT)
    body["options"]["num_predict"] = 384
    return body


def authorizer(alias):
    def authorize(action, first, second, database, origin):
        if action == sqlite3.SQLITE_SELECT:
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_READ:
            if first == "records" and database in (None, "main"):
                return sqlite3.SQLITE_OK
            if alias and first == alias and database in (None, "temp"):
                return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_FUNCTION and second in FUNCTIONS:
            return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY
    return authorize

def boolean(value):
    v = str(value).strip().lower()
    if v in {"true", "yes", "y", "1"}:
        return True
    if v in {"false", "no", "n", "0"}:
        return False
    raise ValueError("expected a boolean")


def list_items(value):
    if not isinstance(value, str):
        return value
    text = value.strip()
    if not (text.startswith("[") and text.endswith("]")):
        raise ValueError("expected a bracketed list")
    for candidate in (text, text.replace("\\'", "'")):
        try:
            return ast.literal_eval(candidate)
        except (ValueError, SyntaxError):
            pass
    return [s.strip().strip("'\"") for s in text[1:-1].split(",")] if text[1:-1].strip() else []


def answer_key(kind, value):
    """A typed equality key; missing rows and failed executions remain distinct."""
    if kind not in TYPES:
        raise ValueError("unexpected result type")
    if value is None or (isinstance(value, str) and value.strip() in {"None", "nan", "np.nan", ""}):
        return ["null"]
    if kind.startswith("list["):
        items = list_items(value)
        if not isinstance(items, (list, tuple)):
            raise ValueError("expected a list")
        inner = kind[5:-1]
        return [kind, sorted((answer_key(inner, v) for v in items), key=compact)]
    if kind == "boolean":
        return [kind, boolean(value)]
    if kind == "number":
        number = float(str(value).strip().replace(",", ""))
        if not math.isfinite(number):
            raise ValueError("expected a finite number")
        return [kind, math.trunc(number * 100)]
    return [kind, str(value).strip()]


def matches(result, kind, truth):
    if result["status"] != "ok":
        return False
    try:
        return answer_key(kind, result["value"]) == answer_key(kind, truth)
    except (TypeError, ValueError, SyntaxError, OverflowError):
        return False


def execute(path, sql, kind, alias=None):
    if not isinstance(sql, str) or not sql.strip() or len(sql.encode()) > 8192:
        return {"status": "error", "error": "missing or oversized query"}
    # The caller supplies two local, data-only SQLite snapshots with a records table.
    uri = Path(path).resolve().as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        if alias:
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,62}", alias) or alias.lower().startswith("sqlite_"):
                raise ValueError("expected a single local relation identifier")
            db.execute(f'CREATE TEMP VIEW "{alias}" AS SELECT * FROM main.records')
        db.execute("PRAGMA query_only=ON")
        db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 1_000_000)
        db.setlimit(sqlite3.SQLITE_LIMIT_EXPR_DEPTH, 50)
        db.set_authorizer(authorizer(alias))
        ticks = 0
        def budget():
            nonlocal ticks
            ticks += 1
            return int(ticks > 40000)
        db.set_progress_handler(budget, 1000)
        try:
            cursor = db.execute(sql)
            if cursor.description is None or len(cursor.description) != 1:
                raise ValueError("return exactly one column")
            rows = cursor.fetchmany(1025 if kind.startswith("list[") else 2)
            if len(rows) > (1024 if kind.startswith("list[") else 1):
                raise ValueError("too many output rows for the result type")
            values = [r[0] for r in rows]
            value = values if kind.startswith("list[") else values[0] if values else None
            if len(compact(value).encode()) > 32768:
                raise ValueError("result exceeds output limit")
            answer_key(kind, value)
            return {"status": "ok", "value": value}
        except (sqlite3.DatabaseError, ValueError, TypeError, SyntaxError, OverflowError) as exc:
            return {"status": "error", "error": str(exc)[:200]}


def calculate(case, paths, sql):
    kind = case["type"]
    sample = execute(paths["sample"], sql, kind)
    alias = None
    # Both snapshots contain one relation. Bind one unresolved local name to
    # that relation on both; a second unresolved name is an ordinary error.
    missing = re.fullmatch(r"no such table: ([A-Za-z_][A-Za-z0-9_]{0,62})", sample.get("error", ""))
    if missing and not missing[1].lower().startswith("sqlite_"):
        alias = missing[1]
        sample = execute(paths["sample"], sql, kind, alias)
    full = execute(paths["full"], sql, kind, alias)
    return {"sql": sql, "relation": alias or "records", "sample": sample, "full": full,
            "passes": matches(sample, kind, case["example"]) and full["status"] == "ok"}


def attempt(case, paths, body, receipts, live):
    value, usage = native_generation(body, receipts, live)
    sql = value["sql"] if set(value) == {"sql"} and isinstance(value["sql"], str) else None
    return {**calculate(case, paths, sql), "usage": usage}


def feedback(first):
    actual = first["sample"]
    if len(compact(actual).encode()) > 768:
        actual = {"status": actual["status"], "description": "sample result exceeded feedback size"}
    data = {"sql": first["sql"], "sample_result": actual}
    if first["full"]["status"] != "ok":
        data["full_execution_error"] = first["full"]["error"]
    return data


def select(first, backup):
    if not first["passes"] and backup is not None and backup["passes"]:
        return backup
    return first


def preview_values(name, values):
    examples = []
    for value in values:
        if value is not None and value not in examples and len(str(value)) <= 55 and "lyric" not in name.lower():
            examples.append(value)
        if len(examples) == 3:
            break
    return examples


def context_from_tables(spec, paths):
    question, kind = spec["question"], spec["type"]
    if not isinstance(question, str) or not question.strip() or kind not in TYPES:
        raise ValueError("expected a question and supported answer type")
    answer_key(kind, spec["example"])
    counts = {}
    expected = None
    for view in ("sample", "full"):
        uri = Path(paths[view]).resolve().as_uri() + "?mode=ro&immutable=1"
        with closing(sqlite3.connect(uri, uri=True)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            fields = [(r[1], r[2]) for r in db.execute("PRAGMA table_info(records)")]
            if not fields or (expected is not None and fields != expected):
                raise ValueError("expected matching records table schemas in both snapshots")
            expected = fields
            counts[view] = db.execute("SELECT count(*) FROM records").fetchone()[0]
            if view == "sample":
                rows = db.execute("SELECT * FROM records LIMIT 20").fetchall()
                schema = [{"name": n, "type": t, "examples": preview_values(n, (r[i] for r in rows))}
                          for i, (n, t) in enumerate(fields)]
    return {"question": question, "type": kind, "example": spec["example"], "schema": schema,
            "rows": counts["full"], "sample_rows": counts["sample"]}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("case", type=Path, help="JSON with question, type and expected example answer")
    ap.add_argument("--sample", type=Path, required=True)
    ap.add_argument("--full", type=Path, required=True)
    ap.add_argument("--receipts", type=Path, required=True)
    ap.add_argument("--repair", choices=("self", "peer", "independent", "none"), default="peer")
    ap.add_argument("--run-local", action="store_true", help="generate missing receipts on local Ollama")
    opts = ap.parse_args()
    paths = {"sample": opts.sample, "full": opts.full}
    case = context_from_tables(json.loads(opts.case.read_bytes()), paths)
    with cache_writer(opts.receipts) if opts.run_local else nullcontext():
        first = attempt(case, paths, request(case, QWEN), opts.receipts, opts.run_local)
        second = None
        if not first["passes"] and opts.repair != "none":
            model = QWEN if opts.repair == "self" else LLAMA
            hint = None if opts.repair == "independent" else feedback(first)
            second = attempt(case, paths, request(case, model, hint), opts.receipts, opts.run_local)
    chosen = select(first, second)
    print(compact({"answer": chosen["full"], "sql": chosen["sql"], "relation": chosen["relation"], "example_passed": chosen["passes"],
                   "calls": 1 + int(second is not None)}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, sqlite3.Error) as exc:
        sys.exit(f"query review failed: {exc}")
