"""Oracle-free checks of related inputs for four public formatting contracts."""

import unicodedata

from checks import execute


def relations(task):
    if task == "ms":
        return [
            ("negation", [s], ["-" + s])
            for qty in ("43.75", "208.375", "802.0625")
            for unit in (" seconds", "H", " weeks")
            for s in [qty + unit]
        ]
    if task == "trim":
        return [
            ("suffix", [base], [base + suffix])
            for base in ("6.7809", "-6.78090", "0.0070803", "300.0000")
            for suffix in ("e+30", "e-40", "e+03")
        ]
    if task == "bytes":
        checks = []
        for radix in (1000, 1024):
            opts = {"binary": radix == 1024, "space": False, "signed": True}
            for power in (2, 4, 6):
                for sign in (1, -1):
                    unit = [sign * radix ** (power + 1), opts]
                    for difference, relation in ((0.25, "equal"), (0.75, "different")):
                        checks.append(
                            (
                                relation,
                                [sign * (radix - difference) * radix**power, opts],
                                unit,
                            )
                        )
        return checks
    if task == "camel":
        return [
            ("canonical", [word, opts], [unicodedata.normalize("NFD", word), opts])
            for opts in (
                {},
                {"locale": "tr"},
                {"preserveConsecutiveUppercase": True},
                {"pascalCase": True, "capitalizeAfterNumber": False},
            )
            for word in (
                "carréBleu",
                "bÉBeurre",
                "FOOÉTrame",
                "İzmirMüzesi",
                "caffÈNero",
                "GaRÇonDeParis",
            )
        ]
    raise ValueError("unknown task")


def holds(relation, left, right):
    which, first, second = relation
    if set(left) != {"value"} or set(right) != {"value"}:
        return False
    a, b = left["value"], right["value"]
    if which == "negation":
        return type(a) in (int, float) and type(b) in (int, float) and a > 0 and b == -a
    if not isinstance(a, str) or not isinstance(b, str) or not a or not b:
        return False
    if which == "suffix":
        return b == a + second[0][len(first[0]) :]
    if which == "canonical":
        return unicodedata.normalize("NFC", a) == unicodedata.normalize("NFC", b)
    if which == "equal":
        return a == b
    if which == "different":
        return a != b
    raise ValueError("unknown relation")


def check_relations(task, source):
    rules = relations(task)
    inputs = [x for _, a, b in rules for x in (a, b)]
    outputs = (
        execute(source, inputs, "commonjs" if task == "ms" else "esm")
        if source is not None
        else None
    )
    passed = (
        sum(
            holds(rule, a, b)
            for rule, a, b in zip(rules, outputs[::2], outputs[1::2], strict=True)
        )
        if outputs is not None
        else 0
    )
    return {"passed": passed, "total": len(rules)}
