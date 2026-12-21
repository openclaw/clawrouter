"""Scalar arithmetic for value-only Excel examples. No generated code is executed."""

import ast
import itertools
import operator
import re
from decimal import ROUND_HALF_UP, Decimal, DecimalException

OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}
FUNCTIONS = {"SUM", "AVERAGE", "MIN", "MAX", "ROUND", "ABS"}
WORDS = re.compile(r"[A-Z]{1,3}")


def parse(text):
    if not isinstance(text, str):
        return None
    text = text.strip().removeprefix("=").strip().upper()
    if not text or len(text) > 256 or not re.fullmatch(r"[A-Z0-9 .()+*/,\-]+", text):
        return None
    try:
        node = ast.parse(text, mode="eval").body
        return node if sum(1 for _ in ast.walk(node)) <= 80 else None
    except (ValueError, SyntaxError, RecursionError):
        return None


def compute(node, values):
    def visit(n):
        if isinstance(n, ast.Name) and WORDS.fullmatch(n.id):
            return Decimal(str(values[n.id]))
        if isinstance(n, ast.Constant) and type(n.value) in (float, int):
            return Decimal(str(n.value))
        if isinstance(n, ast.UnaryOp) and type(n.op) in (ast.UAdd, ast.USub):
            v = visit(n.operand)
            return v if isinstance(n.op, ast.UAdd) else -v
        if isinstance(n, ast.BinOp) and type(n.op) in OPS:
            return OPS[type(n.op)](visit(n.left), visit(n.right))
        if (
            isinstance(n, ast.Call)
            and isinstance(n.func, ast.Name)
            and n.func.id in FUNCTIONS
            and n.args
            and not n.keywords
        ):
            args = [visit(arg) for arg in n.args]
            match n.func.id:
                case "SUM":
                    return sum(args)
                case "AVERAGE":
                    return sum(args) / len(args)
                case "MIN":
                    return min(args)
                case "MAX":
                    return max(args)
                case "ABS" if len(args) == 1:
                    return abs(args[0])
                case "ROUND" if (
                    len(args) == 2
                    and args[1] == args[1].to_integral()
                    and abs(args[1]) <= 12
                ):
                    return args[0].quantize(
                        Decimal(1).scaleb(-int(args[1])), rounding=ROUND_HALF_UP
                    )
        raise ValueError("unsupported scalar expression")

    try:
        result = visit(node)
        return result if result.is_finite() else None
    except (KeyError, ValueError, DecimalException, ArithmeticError):
        return None


def matches(node, row):
    value = compute(node, row["fields"])
    expected = Decimal(str(row["value"]))
    return value is not None and abs(value - expected) <= max(
        Decimal("1e-7"), abs(expected) * Decimal("1e-9")
    )


def library(columns):
    yield from columns
    for a, b in itertools.combinations(columns, 2):
        for op in ("+", "*"):
            yield f"{a}{op}{b}"
        for x, y in ((a, b), (b, a)):
            for op in ("-", "/"):
                yield f"{x}{op}{y}"
            yield f"100*{x}/{y}"
    for fn in ("SUM", "AVERAGE", "MIN", "MAX"):
        yield f"{fn}({','.join(columns)})"


def search(examples):
    for expression in library(list(examples[0]["fields"])):
        node = parse(expression)
        if all(matches(node, row) for row in examples):
            return expression
    return None
