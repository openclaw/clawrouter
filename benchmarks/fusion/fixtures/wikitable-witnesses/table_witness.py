"""Compare two completed table operations against the caller's original table."""
import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass

INTEGER = re.compile(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)")
OPERATIONS = {"count_rows", "read_cell", "sum_cells", "difference", "distinct_count"}


@dataclass(frozen=True)
class Reading:
    value: int
    operation: str
    rows: tuple
    column: int


def validate_table(table):
    if not isinstance(table, list) or not table or not isinstance(table[0], list) or not table[0]:
        raise ValueError("table must include a nonempty header row")
    width = len(table[0])
    if any(not isinstance(row, list) or len(row) != width or
           any(not isinstance(cell, str) for cell in row) for row in table):
        raise ValueError("expected a rectangular table of strings")


def context_id(context):
    if not isinstance(context, dict) or set(context) != {"question", "title", "table"}:
        raise ValueError("context requires question, title and table")
    if not isinstance(context["question"], str) or not context["question"].strip() or not isinstance(context["title"], str):
        raise ValueError("expected a nonblank question and a string title")
    validate_table(context["table"])
    canonical = json.dumps(context, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(canonical.encode()).hexdigest()


def integer_cell(cell):
    literal = cell.strip()
    if not INTEGER.fullmatch(literal):
        return None
    try:
        return int(literal.replace(",", ""))
    except ValueError:
        return None


def evaluate(table, witness):
    if not isinstance(witness, dict):
        return None
    fields = set(witness)
    op = witness.get("op")
    count_without_column = op == "count_rows" and fields == {"op", "rows"}
    if not count_without_column and fields != {"op", "rows", "column"}:
        return None
    rows, column = witness["rows"], witness.get("column", 0)
    if not isinstance(op, str) or op not in OPERATIONS or type(column) is not int:
        return None
    if not isinstance(rows, list) or any(type(i) is not int or not 1 <= i < len(table) for i in rows):
        return None
    if len(set(rows)) != len(rows):
        return None
    if op == "count_rows":
        return Reading(len(rows), op, tuple(sorted(rows)), 0) if column == 0 else None
    if not rows or not 1 <= column <= len(table[0]):
        return None
    cells = [table[i][column - 1].strip() for i in rows]
    if op == "distinct_count":
        return Reading(len({cell for cell in cells if cell}), op, tuple(sorted(rows)), column)
    numbers = [integer_cell(cell) for cell in cells]
    if None in numbers:
        return None
    if op == "read_cell" and len(rows) == 1:
        return Reading(numbers[0], op, tuple(rows), column)
    if op == "difference" and len(rows) == 2:
        return Reading(numbers[0] - numbers[1], op, tuple(rows), column)
    if op == "sum_cells":
        return Reading(sum(numbers), op, tuple(sorted(rows)), column)
    return None


def abstain(reason):
    return {"status": "abstained", "reason": reason, "answer": None}


def receipt_reading(table, digest, receipt):
    if not isinstance(receipt, dict) or receipt.get("context_id") != digest:
        return None, "different_context"
    if not isinstance(receipt.get("attempt_id"), str) or not receipt["attempt_id"].strip():
        return None, "missing_attempt_id"
    result = evaluate(table, receipt.get("witness")) if receipt.get("complete") is True else None
    return (result, None) if result is not None else (None, "unavailable_reading")


def plan_peer(context, first):
    digest = context_id(context)
    _, reason = receipt_reading(context["table"], digest, first)
    return abstain(reason) if reason else {"status": "request_peer", "context_id": digest}


def compare(left, right, match):
    if match not in ("value", "evidence"):
        raise ValueError("match must be value or evidence")
    if left is None or right is None:
        return abstain("unavailable_reading")
    if left.value != right.value:
        return abstain("different_values")
    if match == "evidence" and left != right:
        return abstain("different_evidence")
    return {"status": "accepted", "answer": left.value}


def select(context, first, second, match):
    digest = context_id(context)
    left, reason = receipt_reading(context["table"], digest, first)
    if reason:
        return abstain(reason)
    right, reason = receipt_reading(context["table"], digest, second)
    if reason:
        return abstain(reason)
    if first["attempt_id"] == second["attempt_id"]:
        return abstain("distinct_attempts_required")
    return compare(left, right, match)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("context-id", help="fingerprint the context at worker dispatch")
    commands.add_parser("plan", help="decide whether one more independent call can produce an answer")
    apply = commands.add_parser("apply", help="compare the two returned operations")
    apply.add_argument("--match", required=True, choices=("value", "evidence"))
    args = parser.parse_args()
    try:
        request = json.load(sys.stdin)
        if args.command == "context-id":
            print(context_id(request))
            return
        if not isinstance(request, dict) or not {"context", "first"} <= request.keys():
            raise ValueError("expected context and first")
        if args.command == "plan":
            result = plan_peer(request["context"], request["first"])
        else:
            if "second" not in request:
                raise ValueError("apply requires a second receipt")
            result = select(request["context"], request["first"], request["second"], args.match)
        print(json.dumps(result))
    except (ValueError, TypeError) as exc:
        parser.exit(2, f"invalid input: {exc}\n")


if __name__ == "__main__":
    main()
