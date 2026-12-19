"""Compare the visible output of a SymPy printer with independent TeX expressions."""

import json
from pathlib import Path
import sys


def cases(s):
    x, y, z, label = s.symbols("x y z A")
    for command in (r"\times", r"\cdot", r"\circ", r"\diamond"):
        for factor, tex in ((y, "y"), (z**2, "z^{2}"), (label, "A")):
            yield "command", 2 * factor, command, f"2 {command} {tex}"
    for factor, tex in ((y, "y"), (z**2, "z^{2}")):
        yield "thin-space", 2 * factor, r"\,", f"2\\,{tex}"
    for expr, left, right in ((4 * 4**x, "4", "4^{x}"), (2 * 3**y, "2", "3^{y}")):
        for sep, expected in (("", r"\cdot"), (" ", r"\cdot"), (r"\,", r"\cdot"),
                              (r"\times", r"\times"), ("/", "/")):
            yield "numeric", expr, sep, f"{left} {expected} {right}"


def emit(source):
    sys.path.insert(0, str(source))
    import sympy

    if Path(sympy.__file__).resolve() != source / "sympy/__init__.py":
        raise ValueError("wrong SymPy tree")
    output = []
    for group, expr, sep, expected in cases(sympy):
        try:
            actual = sympy.latex(expr, mul_symbol=sep)
        except (KeyError, TypeError, ValueError):
            actual = None
        output.append({"group": group, "expected": expected, "actual": actual})
    return output


def render(rows):
    from matplotlib.mathtext import MathTextParser

    parser = MathTextParser("path")

    def signature(tex):
        result = parser.parse("$" + tex + "$", dpi=72)
        glyphs = [(font.postscript_name, size, code, x, y) for font, size, code, x, y in result.glyphs]
        return result.width, result.height, result.depth, glyphs, result.rects

    scores = {}
    for row in rows:
        expected = signature(row["expected"])
        try:
            matches = row["actual"] is not None and signature(row["actual"]) == expected
        except ValueError:
            matches = False
        group = scores.setdefault(row["group"], [0, 0])
        group[0] += int(matches)
        group[1] += 1
    return scores


if __name__ == "__main__":
    if sys.argv[1] == "emit":
        result = emit(Path(sys.argv[2]).resolve())
    elif sys.argv[1] == "render":
        result = render(json.load(sys.stdin))
    else:
        sys.exit("expected emit or render")
    print(json.dumps(result))
