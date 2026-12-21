"""Public repair briefs and separately constructed acceptance inputs."""

import hashlib
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
BRIEFS = {
    "bytes": "Fix rounding across unit boundaries in prettyBytes. When the default displayed magnitude rounds to the next decimal or binary unit, use that unit. Keep existing sign, fractional-digit, unit, and formatting behavior elsewhere.",
    "camel": "Fix camelCase capitalization after decomposed accents. Combining marks belong to their base letter when you locate case boundaries. Composed and decomposed inputs should have canonically equivalent outputs, including with locale-specific casing and preserveConsecutiveUppercase. Preserve existing formatting choices and avoid normalizing the whole returned string.",
    "trim": "Fix trimming of an exponent in formatTrim. Trim insignificant zeros in the fractional part of the mantissa; preserve the exponent and suffix exactly. Keep existing handling of plain decimal strings.",
    "ms": "Fix ms parsing negative decimal durations whose integer part has more than one digit. Continue to support the existing positive and negative duration forms, output formatting and invalid-input behavior.",
}
PUBLIC = {
    "bytes": [[999.5], [1023.5, {"binary": True}], [1010]],
    "camel": [
        ["cafe\u0301Bar"],
        ["I\u0307stanbul", {"locale": "tr", "preserveConsecutiveUppercase": True}],
        ["foo-bar"],
    ],
    "trim": [["4.234e+10"], ["1.000"], ["2.4500k"]],
    "ms": [["-10.5h"], ["2.5h"], [120000, {"long": True}]],
}


def hidden(name):
    if name == "bytes":
        cases = [
            [v * (radix**p), {"binary": radix == 1024}]
            for radix in (1000, 1024)
            for p in (0, 1, 3, 7, 8)
            for v in (radix - 0.501, radix - 0.5, -(radix - 0.49), radix + 2)
        ]
        cases.extend(
            [
                [999_900, opts]
                for opts in (
                    {"signed": True},
                    {"bits": True},
                    {"space": False},
                    {"maximumFractionDigits": 1},
                    {"minimumFractionDigits": 2},
                )
            ]
        )
        cases = [args for args in cases if args not in PUBLIC[name]]
        return cases + [[0.9981], [1], [0, {"signed": True}]]
    if name == "camel":
        options = [
            {},
            {"pascalCase": True},
            {"preserveConsecutiveUppercase": True},
            {"capitalizeAfterNumber": False},
            {"locale": "tr", "preserveConsecutiveUppercase": True},
        ]
        cases = [
            [word, opts]
            for opts in options
            for word in (
                "cafe\u0323\u0301Bar",
                "FOOE\u0301Bar",
                "fooE\u0301bar",
                "a-e\u0301-b",
                "ÉcoleDuNord",
                "I\u0307stasyon",
                "foo_3e\u0301Vent",
                "XML_Doc",
            )
        ]
        return cases + [[["one", "very-long-URL"]], ["--already-spaced--"], ["one-two"]]
    if name == "trim":
        return [
            [mantissa + suffix]
            for mantissa in ("1.23000", "-1.000", "0.00120", "1.2345", "0.000", "70")
            for suffix in ("e+20", "e-10", "e+02", "k", "", "%")
        ]
    if name == "ms":
        return [
            [v + unit]
            for v in ("-120.75", "-99.125", "-.5", "-1", "0", ".75", "12.4")
            for unit in ("m", " days", "ms", "")
        ]
    raise ValueError("unknown repair")


def read_pinned(cache, item, kind, fetch=False):
    rec = item[kind]
    suffix = "-test.js" if kind == "suite" else ".js"
    dest = cache / f"{item['id']}-{rec['revision']}{suffix}"
    if dest.is_file():
        raw = dest.read_bytes()
    elif fetch:
        path = rec.get("path", item["path"])
        url = (
            f"https://raw.githubusercontent.com/{item['repo']}/{rec['revision']}/{path}"
        )
        raw = subprocess.check_output(["curl", "-fsSL", "--max-time", "30", url])
    else:
        raise ValueError("missing pinned source: " + dest.name)
    if hashlib.sha256(raw).hexdigest() != rec["sha256"] or len(raw) != rec["bytes"]:
        raise ValueError("source checksum differs: " + dest.name)
    if fetch and not dest.exists():
        with dest.open("xb") as f:
            f.write(raw)
    return raw.decode()


def sources(cache, fetch=False):
    if fetch:
        cache.mkdir(exist_ok=True, parents=True, mode=0o700)
    items = json.loads((HERE / "sources.json").read_bytes())
    out = {
        item["id"]: {
            kind: read_pinned(cache, item, kind, fetch) for kind in ("parent", "fixed")
        }
        for item in items
    }
    if set(out) != set(BRIEFS) or len(out) != len(items):
        raise ValueError("source manifest does not match the cohort")
    return out
