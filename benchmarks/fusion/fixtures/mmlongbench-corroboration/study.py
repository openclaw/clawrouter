"""Replay a 120B-first document panel from four pinned MMLongBench-Doc result files."""
import argparse
import ast
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from grades import as_list, native

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mega-records"))
from consensus import assemble, normalize, read_record
from evaluate import compare
from transfer import cluster_interval

REVISION = "d6887772fc6074be70101393442311b4866ef786"
FILES = {
    "nemotron": ("NVIDIA-Nemotron-3.5-Super-VL-120B-A12B_2026-09-29.json", 591683, "495b58e134b783efede3b61fe11372c12bdf18b7"),
    "gpt41": ("res_gpt-4.1-2025-04-14.json", 1253167, "7176d33a26054b080aee6c4bd785f39ab30a8360"),
    "telemm": ("TeleMM2.0_2026-01-05.json", 2379744, "8048528151071881030db29bfc6810d3ebad3ec9"),
    "gpt4o": ("res_gpt-4o-2024-11-20.json", 852701, "4199eef25bb2dc140b68e6183068b35d25c250c2"),
}
PANEL = ("nemotron", "gpt41", "telemm")
# Official per-document-type summary files at REVISION, evaluated over the same 117 questions.
PUBLISHED = {"nemotron": 0.695498224145439, "telemm": 0.5853942353942354}
CONTEXT = ("answer", "answer_format", "evidence_pages", "evidence_sources")


def observations(cache, *, documents=None):
    models = {}
    for m, (name, size, digest) in FILES.items():
        raw = (cache / name).read_bytes()
        if len(raw) != size or hashlib.sha1(f"blob {size}\0".encode() + raw).hexdigest() != digest:
            raise ValueError(f"pinned result file mismatch for {m}")
        archive = json.loads(raw)
        if documents is None:
            selected = [r for r in archive if r["doc_type"] == "Financial report"]
            if len(selected) != 117:
                raise ValueError("incomplete financial-report results")
        else:
            selected = [r for r in archive if r["doc_id"] in documents]
            if {r["doc_id"] for r in selected} != set(documents):
                raise ValueError("missing selected documents")
        index = {(r["doc_id"], r["question"]): r for r in selected}
        if len(index) != len(selected):
            raise ValueError(f"duplicate document records for {m}")
        models[m] = index
    base = models[PANEL[0]]
    if any(rows.keys() != base.keys() for rows in models.values()):
        raise ValueError("release questions differ")
    rows = []
    for key, first in base.items():
        predictions, grades = {}, {}
        for m, records in models.items():
            r = records[key]
            if any(r[k] != first[k] for k in CONTEXT):
                raise ValueError("release question annotations differ")
            predictions[m] = r["pred"]
            grades[m] = native(r["answer"], r["pred"], r["answer_format"])
            if m in ("gpt41", "gpt4o") and not math.isclose(grades[m], r["score"], abs_tol=1e-12, rel_tol=0):
                raise ValueError(f"native item credit mismatch for {m}")
        if len(set(zip(predictions.values(), grades.values()))) != len(set(predictions.values())):
            raise ValueError("identical extracted answers have inconsistent grades")
        sources = ast.literal_eval(first["evidence_sources"])
        if not isinstance(sources, list) or not all(isinstance(s, str) for s in sources):
            raise ValueError("invalid evidence sources")
        rows.append(dict(doc=key[0], question=key[1], annotation=tuple(first[k] for k in CONTEXT), table="Table" in sources, predictions=predictions, grades=grades))
    if documents is not None:
        return rows
    for m, expected in PUBLISHED.items():
        if not math.isclose(mean(r["grades"][m] for r in rows), expected, abs_tol=1e-12, rel_tol=0):
            raise ValueError(f"native financial-report mean mismatch for {m}")
    return rows


def field_value(pred):
    if isinstance(pred, str) and pred.strip().startswith("["):
        try:
            pred = as_list(pred.strip())
        except (ValueError, SyntaxError):
            pass
    if isinstance(pred, list):
        values = [normalize(x) for x in pred]
        if any(x is None for x in values):
            return {}
        key = ["list", values]
    else:
        value = normalize(pred)
        if value in {None, "", "failed", "failed to extract", "fail to answer"}:
            return {}
        key = ["scalar", value]
    return {"answer": json.dumps(key, ensure_ascii=False)}


def choose(predictions):
    records = [field_value(predictions[m]) for m in PANEL]
    readers = [lambda r=r: r for r in records]
    field = read_record(["answer"], readers)
    fill = read_record(["answer"], readers, policy="fill")
    exact = assemble(["answer"], records)
    if field["sources"] != exact["sources"]:
        raise ValueError("early exit changed the selected answer")
    def source(result):
        return PANEL[result["sources"]["answer"]] if result["sources"] else None
    return source(field), source(fill), field["calls"], fill["calls"], bool(records[0])


def summarize(rows):
    results, groups, calls, changes = [], defaultdict(list), Counter(), defaultdict(Counter)
    for row in rows:
        source, fallback, vote_calls, fill_calls, usable = choose(row["predictions"])
        grades = row["grades"]
        panel_score = grades.get(source, 0.0)
        observed = {**grades, "vote": panel_score, "fill": grades.get(fallback, 0.0),
                    "panel_oracle": max(grades[m] for m in PANEL)}
        groups[row["doc"]].append(len(results))
        results.append(observed)
        calls.update(vote=vote_calls, fill=fill_calls)
        if source is not None and source != PANEL[0]:
            label = "override" if usable else "repair"
            delta = panel_score - grades[PANEL[0]]
            changes[label]["wins" if delta > 0 else "losses" if delta < 0 else "ties"] += 1
    scores = {k: mean(r[k] for r in results) for k in results[0]}
    macro = {k: mean(mean(results[i][k] for i in g) for g in groups.values()) for k in scores}
    lead = [r["nemotron"] for r in results]
    return dict(questions=len(rows), documents=len(groups), scores=scores, document_means=macro,
                calls=calls, changes=dict(changes), vs_120b=compare([r["vote"] for r in results], lead),
                paired_document_interval=cluster_interval(list(groups.values()), [r["vote"] - r["nemotron"] for r in results]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    rows = observations(parser.parse_args().cache)
    print(json.dumps({"financial_reports": summarize(rows), "table_evidence": summarize([r for r in rows if r["table"]])}, indent=2))
