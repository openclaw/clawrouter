"""Run issue-derived printing checks inside one pinned SymPy source tree."""

import itertools
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET


def multiplication(s):
    x, y = s.symbols("x y")
    expr = 3 * x**2 * y

    def has_separator(separator):
        try:
            rendered = s.latex(expr, mul_symbol=separator).replace(" ", "")
        except (KeyError, ValueError, TypeError):
            return False
        return rendered == separator.join(("3", "x^{2}", "y"))

    targets = [has_separator(separator) for separator in (r"\,", r"\star")]
    preserved = [s.latex(expr, mul_symbol=option) for option in (None, "dot", "times", "ldot")]
    return targets, preserved


def signed_forms(product):
    terms = (("+", "A"), ("-", "B"), ("-", product))
    return {
        "".join(sign + term for sign, term in permutation).lstrip("+")
        for permutation in itertools.permutations(terms)
    }


def subtraction(s):
    a, b = [s.MatrixSymbol(name, 2, 2) for name in ("A", "B")]
    printers = ((str, "A*B"), (lambda e: s.pretty(e, use_unicode=True), "A⋅B"), (s.latex, "AB"))
    targets, preserved = [], []
    for printer, product in printers:
        # The issue specifies signs and coefficients, with no required term order.
        rendered = printer(a - a*b - b).replace(" ", "")
        targets.append(rendered in signed_forms(product))
        preserved.append(printer(a + b))
    return targets, preserved


def nested_settings(s):
    x, y = s.symbols("x y")
    half = s.S(1) / 2
    eq, limit = s.Eq(x, half), s.Limit(x, x, half)
    code = s.python(s.Eq(x, y)).splitlines()
    targets = [
        s.sstr(eq, sympy_integers=True) == "Eq(x, S(1)/2)",
        s.sstr(limit, sympy_integers=True) == "Limit(x, x, S(1)/2)",
        len(code) == 3 and set(code[:2]) == {"x = Symbol('x')", "y = Symbol('y')"}
        and code[-1] == "e = Eq(x, y)",
    ]
    return targets, [s.sstr(eq), s.sstr(limit), s.sstr(x + half, sympy_integers=True)]


def mathml(s):
    def visible_subscript(name, base):
        node = ET.fromstring(s.mathml(s.Symbol(name), printer="presentation"))
        # A token such as <mi> cannot contain the <msub> layout element.
        return (node.tag == "msub" and len(node) == 2
                and ["".join(child.itertext()) for child in node] == [base, "2"])

    targets = [visible_subscript(name, base) for name, base in (("x2", "x"), ("theta2", "θ"))]
    preserved = [s.mathml(s.Symbol("x"), printer=mode) for mode in ("presentation", "content")]
    return targets, preserved


PROBES = {"13798": multiplication, "14248": subtraction, "14531": nested_settings, "15976": mathml}


if __name__ == "__main__":
    source = Path(sys.argv[2]).resolve()
    sys.path.insert(0, str(source))
    import sympy

    if Path(sympy.__file__).resolve() != source / "sympy" / "__init__.py":
        raise ValueError("expected to load the supplied source tree")
    targets, controls = PROBES[sys.argv[1]](sympy)
    print(json.dumps({"targets": targets, "controls": controls}, ensure_ascii=False))
