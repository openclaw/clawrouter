"""Reproduce MMLongBench-Doc native question credit on the financial-report cohort."""
import ast
import math
import re


def clean(value):
    text = re.sub(r"\s*\([^)]*\)", "", str(value).lower().strip()).strip()
    return re.sub(r"""^['"]|['"]$""", "", text).strip().lstrip("$").strip().rstrip("%").strip()


def exact_field(text):
    return ("https://" in text or text.endswith((".py", "ipynb")) or text.startswith("page")
            or "a.m." in text or "p.m." in text or bool(re.fullmatch(
                r"\d+(?:-\d+|\s\d+)?|\d{4}[-\s]\d{2}(?:[-\s]\d{2})?|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", text)))


def similarity(left, right):
    if left == right:
        return 1.0
    previous = list(range(len(right) + 1))
    for i, x in enumerate(left, 1):
        current = [i]
        for j, y in enumerate(right, 1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j - 1] + (x != y)))
        previous = current
    value = 1 - previous[-1] / max(len(left.upper()), len(right.upper()))
    return value if value > 0.5 else 0.0


def number_close(target, predicted):
    def places(value):
        token = str(value)
        return len(token.split(".")[-1]) if "." in token else 3
    for scaled in (target / 100, target, target * 100):
        digits = max(2, min(places(scaled), places(predicted)))
        if math.isclose(scaled, predicted, rel_tol=0.01) or round(scaled, digits) == round(predicted, digits):
            return True
    return False


def as_list(value):
    if isinstance(value, str) and value.startswith("["):
        value = ast.literal_eval(value)
    return value if isinstance(value, list) else [value]


def native(target, prediction, kind):
    if kind not in ("Int", "Float", "Str", "None", "List"):
        raise ValueError("unknown answer format")
    try:
        if kind == "Int":
            return float(int(target) == int(float(prediction)))
        if kind == "Float":
            return float(number_close(float(clean(target)), float(clean(prediction))))
        if kind in ("Str", "None"):
            left, right = clean(target), clean(prediction)
            return float(left == right) if exact_field(left) else similarity(left, right)
        left = sorted(clean(v) for v in as_list(target))
        right = sorted(clean(v) for v in as_list(prediction))
        if not left or len(left) != len(right):
            return 0.0
        try:
            float(left[0])
            numeric = True
        except ValueError:
            numeric = False
        if numeric or exact_field(left[0]):
            return float("-".join(left) == "-".join(right))
        return min(similarity(x, y) for x, y in zip(left, right, strict=True))
    except (SyntaxError, TypeError, ValueError, OverflowError):
        return 0.0
