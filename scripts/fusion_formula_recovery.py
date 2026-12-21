"""Scalar arithmetic for value-only Excel examples. No generated code is executed."""

import ast
import itertools
import operator
import re
from decimal import (
    ROUND_HALF_EVEN,
    ROUND_HALF_UP,
    Context,
    Decimal,
    DecimalException,
    DivisionByZero,
    InvalidOperation,
    Overflow,
    localcontext,
)
from fractions import Fraction

_ARITHMETIC = Context(
    prec=28,
    rounding=ROUND_HALF_EVEN,
    Emin=-999999,
    Emax=999999,
    traps=[InvalidOperation, DivisionByZero, Overflow],
)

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
        nodes = list(ast.walk(node))
        if len(nodes) > 80:
            return None
        # The AST stores floats as doubles. Use the original decimal spelling.
        for item in nodes:
            if isinstance(item, ast.Constant) and type(item.value) in (float, int):
                item.value = Decimal(ast.get_source_segment(text, item))
                if not item.value.is_finite() or abs(item.value.adjusted()) > 1000:
                    return None
        return node
    except (ValueError, SyntaxError, RecursionError, DecimalException):
        return None


def compute(node, values, *, exact_rational=False):
    """Use decimal workbook semantics by default, or exact fractions for fitting."""
    number = Fraction if exact_rational else Decimal

    def visit(n):
        if isinstance(n, ast.Name) and WORDS.fullmatch(n.id):
            return number(str(values[n.id]))
        if isinstance(n, ast.Constant) and isinstance(n.value, Decimal):
            return Fraction(n.value) if exact_rational else n.value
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
                    len(args) == 2 and abs(args[1]) <= 12 and args[1] == int(args[1])
                ):
                    if exact_rational:
                        scale = Fraction(10) ** int(args[1])
                        units = int(abs(args[0]) * scale + Fraction(1, 2))
                        return (units if args[0] >= 0 else -units) / scale
                    return args[0].quantize(
                        Decimal(1).scaleb(-int(args[1])), rounding=ROUND_HALF_UP
                    )
        raise ValueError("unsupported scalar expression")

    try:
        with localcontext(_ARITHMETIC):
            result = visit(node)
            return result if exact_rational or result.is_finite() else None
    except (KeyError, ValueError, DecimalException, ArithmeticError):
        return None


def matches(node, row):
    value = compute(node, row["fields"])
    with localcontext(_ARITHMETIC):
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


def fit_adjustment(rows, expressions):
    """Fit one bounded rational offset or scale and check it on every visible row."""
    targets = [Fraction(row["value"]) for row in rows]
    if len(set(targets)) < 2:
        return None
    winners = []
    for expression in dict.fromkeys(expressions):
        node = parse(expression)
        if node is None:
            continue
        values = [compute(node, row["fields"], exact_rational=True) for row in rows]
        if None in values or len(set(values)) < 2:
            continue
        anchor = next(i for i, value in enumerate(values) if value != 0)
        adjustments = (
            ("+", targets[0] - values[0]),
            ("*", targets[anchor] / values[anchor]),
        )
        basis = expression.strip().removeprefix("=").strip().upper()
        for op, value in adjustments:
            if (
                not value
                or (op == "*" and value == 1)
                or max(abs(value.numerator), value.denominator) > 1_000_000
            ):
                continue
            formula = f"({basis}){op}({value})"
            candidate = parse(formula)
            if candidate is not None and all(matches(candidate, row) for row in rows):
                winners.append(formula)
    return min(winners, key=lambda f: (len(f), f), default=None)


def checked_number(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise TypeError("Expected a finite numeric field or decimal string")
    try:
        number = Decimal(str(value), context=_ARITHMETIC.copy())
        if not number.is_finite() or abs(number.adjusted()) > 1000:
            raise ValueError("Numeric field is outside the supported decimal range")
        return number
    except DecimalException as exc:
        raise ValueError("Invalid decimal field") from exc


def checked_examples(rows):
    if not isinstance(rows, list) or len(rows) != 3:
        raise ValueError("Supply three example rows")
    examples = []
    columns = None
    signatures = set()
    for row in rows:
        if (
            not isinstance(row, dict)
            or set(row) != {"fields", "value"}
            or not isinstance(row["fields"], dict)
        ):
            raise ValueError("Each example needs fields and a value")
        fields = row["fields"]
        if not 1 <= len(fields) <= 6 or any(
            not isinstance(k, str)
            or not WORDS.fullmatch(k)
            or (len(k) == 3 and k > "XFD")
            for k in fields
        ):
            raise ValueError("Use one to six uppercase Excel column letters")
        if columns is None:
            # Excel column order makes the simple-expression tie break stable across JSON key order.
            columns = sorted(fields, key=lambda k: (len(k), k))
        if set(fields) != set(columns):
            raise ValueError("The same field names are required in every example")
        values = {k: checked_number(fields[k]) for k in columns}
        signatures.add(tuple(values.values()))
        examples.append({"fields": values, "value": checked_number(row["value"])})
    if len(signatures) != 3:
        raise ValueError("Supply three distinct input rows")
    return examples


_USE_SEARCH = object()


def recover_formula(formula, examples, *, peer_formula=_USE_SEARCH):
    """Return an expression that fits the observed rows, or an explicit unresolved result."""
    if formula is not None and not isinstance(formula, str):
        raise ValueError("The proposed formula must be a string or null")
    if (
        peer_formula is not _USE_SEARCH
        and peer_formula is not None
        and not isinstance(peer_formula, str)
    ):
        raise ValueError("The peer formula must be a string or null")
    rows = checked_examples(examples)
    primary = parse(formula)
    matches_primary = sum(matches(primary, row) for row in rows)
    if matches_primary == len(rows):
        return {
            "status": "model",
            "formula": formula.strip(),
            "model_matches": matches_primary,
        }
    if peer_formula is _USE_SEARCH:
        alternative = search(rows)
        status = "search"
    else:
        peer = parse(peer_formula)
        alternative = (
            peer_formula.strip()
            if peer is not None and all(matches(peer, row) for row in rows)
            else None
        )
        status = "peer"
    return {
        "status": status if alternative is not None else "unresolved",
        "formula": alternative,
        "model_matches": matches_primary,
    }


def recover_with_model(examples, propose=None, *, fit_constants=False):
    """Try fixed formulas, optionally fit one constant, and call a supplied provider on a miss."""
    rows = checked_examples(examples)
    from_search = search(rows)
    if from_search is not None:
        return {"status": "search", "formula": from_search, "model_called": False}
    if fit_constants:
        calibrated = fit_adjustment(rows, library(rows[0]["fields"]))
        if calibrated is not None:
            return {
                "status": "calibrated",
                "formula": calibrated,
                "model_called": False,
            }
    if propose is None:
        return {"status": "unresolved", "formula": None, "model_called": False}
    formula = propose()
    if formula is not None and not isinstance(formula, str):
        raise ValueError("The model callback must return a formula string or null")
    node = parse(formula)
    if node is not None and all(matches(node, r) for r in rows):
        return {"status": "model", "formula": formula.strip(), "model_called": True}
    return {"status": "unresolved", "formula": None, "model_called": True}


if __name__ == "__main__":
    import argparse
    import json
    from pathlib import Path

    p = argparse.ArgumentParser(
        description="Check a proposed scalar formula against three example rows and try simple alternatives if needed."
    )
    p.add_argument("input", type=Path, help="JSON file with formula and examples")
    p.add_argument(
        "--fit-constants",
        action="store_true",
        help="Recover a local formula from an examples-only file, allowing one fitted scale or offset",
    )
    p.add_argument(
        "--model",
        help="Try this Chat Completions model after calibrated local search misses",
    )
    p.add_argument(
        "--base-url", help="Chat Completions API base URL, including the version path"
    )
    p.add_argument(
        "--api-key-env",
        help="Environment variable containing the optional provider bearer key",
    )
    args = p.parse_args()
    if (args.model is None) != (args.base_url is None):
        p.error("--model and --base-url must be supplied together")
    if args.api_key_env is not None and args.model is None:
        p.error("--api-key-env requires --model and --base-url")
    try:
        data = json.loads(args.input.read_bytes(), parse_float=Decimal)
        if args.fit_constants or args.model is not None:
            if not isinstance(data, dict) or set(data) != {"examples"}:
                raise ValueError(
                    "Local search and model fallback require an examples-only input"
                )
            if args.model is None:
                result = recover_with_model(data["examples"], fit_constants=True)
            else:
                from fusion_formula_chat import recover_with_chat

                result = recover_with_chat(
                    data["examples"],
                    model=args.model,
                    base_url=args.base_url,
                    api_key_env=args.api_key_env,
                )
        else:
            if not isinstance(data, dict) or set(data) not in (
                {"formula", "examples"},
                {"formula", "examples", "peer_formula"},
            ):
                raise ValueError("Input requires formula and examples")
            result = recover_formula(**data)
        print(json.dumps(result, indent=2))
    except (TypeError, ValueError, OSError) as exc:
        p.exit(2, f"formula recovery: {exc}\n")
