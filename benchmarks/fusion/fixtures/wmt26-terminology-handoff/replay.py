"""Replay Spanish-to-Basque frontier handoffs on the two pinned WMT26 terminology domains."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import re
from statistics import mean
import subprocess
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from urllib.request import urlopen
import unicodedata

from sacrebleu.metrics import CHRF


HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / "sources.json").read_bytes())
DOMAINS = ("automotion", "energy")
MODELS = {"gpt": ("cuni-ufal-gpt-56-sol", "cuni-ufal-gpt-56-sol"),
          "opus": ("agentic-track1-opus-amazon-hyd", "agentic_track1_opus_amazon-hyd")}
MODES = ("proper", "random", "noterm")
CHRF = CHRF(beta=2, word_order=0)


def verify(name, raw, sources=SOURCES):
    meta = sources[name]
    blob = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    if len(raw) != meta["size"] or blob != meta["blob"]:
        raise ValueError("Pinned release file differs: " + name)


def fetch_missing(root, sources=SOURCES, *, repository="wmt-conference/wmt26-terminology"):
    for name, meta in sources.items():
        path = root / name
        if path.exists():
            verify(name, path.read_bytes(), sources)
            continue
        url = f"https://raw.githubusercontent.com/{repository}/{meta['revision']}/{quote(name)}"
        with urlopen(url, timeout=30) as stream:
            raw = stream.read(meta["size"] + 1)
        verify(name, raw, sources)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
                temporary = Path(tmp.name)
                tmp.write(raw)
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)


def load(root, name, sources=SOURCES):
    raw = (root / name).read_bytes()
    verify(name, raw, sources)
    return json.loads(raw)


def decide(root, domain):
    suffix = f"{domain}.eseu.json"
    sources = load(root, "data/public/track1/text." + suffix)
    glossary = load(root, "data/public/track1/terms." + suffix)
    docs = [{"source": src} for src in sources]
    for name, (folder, system) in MODELS.items():
        for mode in MODES:
            outputs = load(root, f"data/submissions/{folder}/track1/{system}.{mode}.{suffix}")
            for doc, output in zip(docs, outputs, strict=True):
                if not isinstance(output, str) or not output.strip() or len(output.split("\n")) != len(doc["source"].split("\n")):
                    raise ValueError("Translation missing or paragraph boundaries differ from the input")
                doc.setdefault(name, {})[mode] = output
    payload = json.dumps(dict(docs=docs, **glossary), ensure_ascii=False)
    plans = json.loads(subprocess.check_output(["node", HERE / "choose.mjs"], input=payload, text=True))
    return docs, plans


def normalized(text):
    return " ".join(unicodedata.normalize("NFC", text).lower().split())


def realized(paragraph, output, *, target_field="target_inflected"):
    # Each occurrence of the same annotated surface needs a separate occurrence in the output.
    forms = Counter(normalized(t[target_field]) for seg in paragraph.get("segments", [])
                    for t in seg.get("terms", []) if t.get(target_field))
    text = normalized(output)
    hits = sum(min(n, len(re.findall(r"(?<!\w)" + re.escape(form) + r"(?!\w)", text)))
               for form, n in forms.items())
    return hits, sum(forms.values())


def candidates(doc, plan):
    fixed = {name + "_" + mode: doc[name][mode].split("\n") for name in MODELS for mode in MODES}
    for name, primary, peer in (("forward", "gpt", "opus"), ("reverse", "opus", "gpt"), ("distractor", "gpt", "opus")):
        choice = peer if plan[name]["selected"] == "peer" else primary
        fixed[name] = fixed[choice + "_proper"]
    fixed["paragraphs"] = [b if c["selected"] == "peer" else a
                           for a, b, c in zip(fixed["gpt_proper"], fixed["opus_proper"], plan["paragraphs"], strict=True)]
    return fixed


def grade(root, domain, docs, plans):
    gold = load(root, f"data/unified/vicomtech.{domain}.eseu.track1.json")
    if gold["paragraph_delimiter"] != "\n" or gold["pair"] != "eseu":
        raise ValueError("Unexpected organizer alignment")
    rows = []
    for doc, plan, reference in zip(docs, plans, gold["documents"], strict=True):
        paras = reference["paragraphs"]
        if [p["source"] for p in paras] != doc["source"].split("\n"):
            raise ValueError("Public source differs from the grading reference")
        kept = [i for i, p in enumerate(paras) if p.get("reference") is not None]
        if not kept:
            raise ValueError("Document has no gradeable reference")
        ref = "\n".join(paras[i]["reference"] for i in kept)
        grades = {}
        for name, translations in candidates(doc, plan).items():
            selected = "\n".join(translations[i] for i in kept)
            hits = [realized(paras[i], translations[i]) for i in kept]
            grades[name] = {"chrf": CHRF.sentence_score(selected, [ref]).score,
                            "hits": sum(h for h, _ in hits), "total": sum(n for _, n in hits)}
        reference_hits = sum(realized(paras[i], paras[i]["reference"])[0] for i in kept)
        rows.append(dict(plan=plan, grades=grades, kept=len(kept), paragraphs=len(paras), reference_hits=reference_hits))
    return rows


def interval(values):
    rng = random.Random(45207)
    draws = sorted(mean(rng.choices(values, k=len(values))) for _ in range(2500))
    return [round(draws[i], 3) for i in (62, 2437)]


def summarize(rows):
    report = {}
    for name in rows[0]["grades"]:
        grades = [row["grades"][name] for row in rows]
        report[name] = dict(chrf=mean(g["chrf"] for g in grades), hits=sum(g["hits"] for g in grades),
                            total=sum(g["total"] for g in grades))
    plans = [row["plan"] for row in rows]
    handoffs = {}
    for name, base in (("forward", "gpt_proper"), ("reverse", "opus_proper"), ("distractor", "gpt_proper"),
                       ("paragraphs", "gpt_proper")):
        decisions = [p["paragraphs"] if name == "paragraphs" else [p[name]] for p in plans]
        switched = [any(c["selected"] == "peer" for c in doc) for doc in decisions]
        gains = [r["grades"][name]["chrf"] - r["grades"][base]["chrf"] for r in rows]
        changed_gains = [v for v, changed in zip(gains, switched) if changed]
        handoffs[name] = dict(requested_peer_docs=sum(any(c["firstMatched"] < c["applicable"] for c in doc) for doc in decisions),
                              switched_docs=sum(switched), units_taken_from_peer=sum(c["selected"] == "peer" for doc in decisions for c in doc),
                              chrf_delta=mean(gains), interval=interval(gains),
                              chrf_delta_switched=mean(changed_gains) if changed_gains else None)
    coverage = {k: sum(p["fixed"][k]["matched"] for p in plans) for k in plans[0]["fixed"]}
    for name, base, alt in (("forward", "gpt", "opus"), ("reverse", "opus", "gpt"), ("distractor", "gpt", "opus")):
        coverage[name] = sum(p["fixed"][(alt if p[name]["selected"] == "peer" else base) + "_proper"]["matched"] for p in plans)
    guidance = {}
    for model in MODELS:
        for control in ("noterm", "random"):
            gains = [r["grades"][model + "_proper"]["chrf"] - r["grades"][model + "_" + control]["chrf"] for r in rows]
            guidance[model + "_vs_" + control] = dict(chrf_delta=mean(gains), interval=interval(gains))
    return dict(documents=len(rows), paragraphs=sum(r["paragraphs"] for r in rows),
                graded_paragraphs=sum(r["kept"] for r in rows), reference_hits=sum(r["reference_hits"] for r in rows),
                guidance=guidance,
                applicable_doc_terms=sum(p["forward"]["applicable"] for p in plans), matched_doc_terms=coverage,
                grades=report, handoffs=handoffs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("--fetch", action="store_true", help="download missing pinned release files")
    args = parser.parse_args()
    if args.fetch:
        fetch_missing(args.release)
    # Finish both selections before loading either evaluation reference.
    pending = {domain: decide(args.release, domain) for domain in DOMAINS}
    decisions = {domain: plans for domain, (_, plans) in pending.items()}
    seal = hashlib.sha256(json.dumps(decisions, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    rows = {domain: grade(args.release, domain, *items) for domain, items in pending.items()}
    print(json.dumps(dict(decisions_sha256=seal, by_domain={d: summarize(v) for d, v in rows.items()},
                          pooled=summarize([r for v in rows.values() for r in v])), indent=2))


if __name__ == "__main__":
    main()
