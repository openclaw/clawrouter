"""Rebuild the text-free fixture from the organisers' immutable grand Parquet."""
import argparse
import hashlib
import json
import math
import re
import subprocess
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "source.json").read_bytes())
PREFIX = "official_###_eng_Latn_###_"
SLOT = re.compile(r"(?<![\\$])\{\{([A-Za-z_][A-Za-z_0-9]*)\}\}")


def names(text):
    remainder = SLOT.sub("", text)
    return None if "{" in remainder or "}" in remainder else sorted(SLOT.findall(text))


def repair(first, expected):
    actual = names(first)
    if actual is None or actual == expected or len(actual) != len(expected) or len(set(expected)) != 1:
        return None
    return SLOT.sub(lambda _: "{{" + expected[0] + "}}", first)


def render_check(text, expected):
    """Run only a literal/variable AST with unique inert markers in a real template engine."""
    from jinja2 import Environment, StrictUndefined, TemplateError, nodes
    engine = Environment(undefined=StrictUndefined, autoescape=False, keep_trailing_newline=True)
    engine.globals.clear()
    markers = {name: f"FUSION_RENDER_VALUE_{i}_END" for i, name in enumerate(sorted(set(expected)))}
    if any(value in text for value in markers.values()):
        raise ValueError("sentinel collision")
    try:
        ast = engine.parse(text)
        for output in ast.body:
            if type(output) is not nodes.Output or any(type(n) not in (nodes.Name, nodes.TemplateData) for n in output.nodes):
                return "unsupported"
        rendered = engine.from_string(ast).render(markers)
    except TemplateError:
        return "invalid"
    return "pass" if all(rendered.count(markers[n]) == count for n, count in Counter(expected).items()) else "invalid"


def software_rows(parquet):
    # The pinned file is sorted by item_id. Check IDs even in groups straddling language boundaries.
    for g in range(parquet.num_row_groups):
        stats = parquet.metadata.row_group(g).column(0).statistics
        if stats and (stats.max < PREFIX or stats.min >= PREFIX + "\uffff"):
            continue
        ids = parquet.read_row_group(g, columns=["item_id"]).column(0).to_pylist()
        indexes = [i for i, key in enumerate(ids) if key.startswith(PREFIX) and key.split("_###_")[3] == "software"]
        if indexes:
            group = parquet.read_row_group(g, columns=SPEC["columns"])
            yield from group.take(indexes).to_pylist()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def same_screen_scores(record, first, peer):
    scores = []
    for entry in json.loads(record) if record else []:
        for screen in entry["screens"]:
            a, b = (screen["task2_pred"].get(m) for m in (first, peer))
            if a is None or b is None:
                continue
            if not all(type(v) in (int, float) and math.isfinite(v) and 0 <= v <= 100 for v in (a, b)):
                raise ValueError("invalid human score")
            scores.append([a, b])
    return scores


def project(rows):
    cases, inputs, ids = [], [], set()
    coverage = [{"all": 0, "eligible": 0, "covered": 0, "covered_eligible": 0} for _ in SPEC["pairs"]]
    for row in rows:
        item, src = row["item_id"], row["src"]
        if item in ids:
            raise ValueError("duplicate item")
        ids.add(item)
        _, _, lang, _, doc, _ = item.split("_###_")
        hyps, expected = json.loads(row["hyps"]), names(src)
        if expected and render_check(src, expected) != "pass":
            raise ValueError("source did not render")
        for i, (a, b) in enumerate(SPEC["pairs"]):
            first, peer = hyps.get(a), hyps.get(b)
            covered = all(isinstance(text, str) and text.strip() for text in (first, peer))
            counts = coverage[i]
            counts["all"] += 1
            counts["eligible"] += bool(expected)
            counts["covered"] += covered
            counts["covered_eligible"] += bool(expected) and covered
            if not expected or not covered:
                continue
            fixed = repair(first, expected)
            inputs.append({"source": src, "first": first, "peer": peer})
            cases.append({"pair": i, "id": digest(item), "source": digest(src), "doc": digest(doc), "lang": lang,
                          "repairable": fixed is not None, "repaired_is_peer": fixed is not None and fixed == peer,
                          "first_render": render_check(first, expected), "peer_render": render_check(peer, expected),
                          "screens": same_screen_scores(row["ground_truth__record"], a, b)})
    decisions = json.loads(subprocess.check_output(["node", str(HERE / "check.mjs")], input=json.dumps(inputs).encode()))
    for case, decision in zip(cases, decisions, strict=True):
        if decision["first_ok"] is None or decision["peer_ok"] is None:
            raise ValueError("source eligibility differs between implementations")
        case.update(decision)
    return sorted(cases, key=lambda r: (r["pair"], r["id"])), coverage


def write_result(cases, coverage, output):
    (output / "cases.jsonl").write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in cases))
    (output / "coverage.json").write_text(json.dumps(coverage, indent=2) + "\n")


if __name__ == "__main__":
    import pyarrow.parquet as pq
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet", type=Path)
    parser.add_argument("output", type=Path, help="existing output directory")
    args = parser.parse_args()
    with args.parquet.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != SPEC["sha256"]:
            raise ValueError("source digest mismatch")
    write_result(*project(software_rows(pq.ParquetFile(args.parquet))), args.output)
