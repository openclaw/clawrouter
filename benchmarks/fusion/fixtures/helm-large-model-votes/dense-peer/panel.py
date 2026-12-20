"""Recreate the dense-adjudicator cohorts from generation-pinned HELM objects."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from verify import FILES, download, path_for, project_run
from votes import digest, identity, read_lines, require

DEV = ("public_relations", "high_school_psychology", "high_school_macroeconomics", "high_school_microeconomics")
TEST = ("management", "econometrics", "high_school_government_and_politics", "professional_accounting")
MODELS = ("gpt", "claude", "small", "medium", "llama")
SIZES = MODELS[2:]


def project(directory, manifest):
    expected = {(s, m, f) for s in DEV + TEST for m in MODELS for f in FILES}
    require(len(manifest) == len(expected) and {(r["task"], r["model"], r["file"]) for r in manifest} == expected,
            "unexpected panel manifest")
    records = {(r["task"], r["model"], r["file"]): r for r in manifest}
    rows = []
    parity = Counter()
    for subject in DEV + TEST:
        runs, requests, questions = {}, {}, {}
        for model in MODELS:
            files = {}
            for f in FILES:
                rec = records[subject, model, f]
                raw = path_for(directory, rec).read_bytes()
                require(digest(raw) == rec["sha256"], "source hash differs")
                files[f] = json.loads(raw)
            runs[model] = project_run(subject, files, distinguish_instances=True)
            requests[model] = {}
            for state in files["scenario_state.json"]["request_states"]:
                inst = state["instance"]
                text = inst["input"]["text"]
                options = [ref["output"]["text"] for ref in inst["references"]]
                key = (inst["id"], identity(subject, text, options))
                questions[key] = (text, options)
                request = state["request"]
                # Model/deployment are the intended treatment; retain the full rendered
                # prompt, shots, generation limits, stop sequences and sampling settings.
                requests[model][key] = {k: v for k, v in request.items() if k not in {"model", "model_deployment"}}
        keys = runs["gpt"].keys()
        require(all(run.keys() == keys for run in runs.values()), "source questions differ")
        for key in sorted(keys):
            golds = {run[key][0] for run in runs.values()}
            require(len(golds) == 1, "source references differ")
            gold = list(golds.pop())
            text, options = questions[key]
            parity["all"] += 1
            parity["same_llama_request"] += all(requests[m][key] == requests["llama"][key] for m in SIZES)
            parity["same_five_requests"] += all(requests[m][key] == requests["llama"][key] for m in MODELS)
            rows.append({"id": key[1], "subject": subject, "question": text, "options": options, "gold": gold,
                         "answers": {m: runs[m][key][1] for m in MODELS}})
    return rows, dict(parity)


def cohorts(rows):
    counts = Counter(identity("", r["question"], r["options"]) for r in rows)
    eligible = [r for r in rows if counts[identity("", r["question"], r["options"])] == 1
                and len(r["gold"]) == 1 and all(r["answers"][m] for m in ("gpt", "claude"))]
    return eligible, select_disagreements(eligible, DEV)


def select_disagreements(eligible, subjects):
    selected = []
    for s in subjects:
        pool = [r for r in eligible if r["subject"] == s and r["answers"]["gpt"] != r["answers"]["claude"]]
        selected.extend(sorted(pool, key=lambda r: digest(("dense-peer-v1/" + r["id"]).encode()))[:12])
    return selected


def archive(rows):
    totals = Counter()
    for row in rows:
        a, gold = row["answers"], row["gold"][0]
        agreed = a["gpt"] == a["claude"]
        totals["questions"] += 1
        totals["disagreements"] += not agreed
        totals["wrong_agreements"] += agreed and a["gpt"] != gold
        totals["both_peers_wrong"] += gold not in (a["gpt"], a["claude"]) and not agreed
        for model in MODELS:
            totals[model] += a[model] == gold
        for model in SIZES:
            totals[model + "_correct_on_wrong_agreements"] += agreed and a["gpt"] != gold and a[model] == gold
            for prior in ("gpt", "claude"):
                independent = a[prior] if agreed else (a[model] or a[prior])
                vote = independent if independent in (a["gpt"], a["claude"]) else a[prior]
                key = model + "_" + prior
                totals[key + "_open"] += independent == gold
                totals[key + "_vote"] += vote == gold
                totals[key + "_rescues"] += independent == gold and vote != gold
                totals[key + "_harms"] += independent != gold and vote == gold
    return dict(totals)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("directory", type=Path)
    ap.add_argument("--download", action="store_true", help="fetch any missing pinned source objects")
    ap.add_argument("--emit-inputs", choices=("first", "confirmation"),
                    help="write the selected label-free questions as JSONL for a new model run")
    args = ap.parse_args()
    manifest = read_lines(HERE / "sources.jsonl")
    if args.download:
        download(args.directory, manifest)
    rows, parity = project(args.directory, manifest)
    eligible, selected = cohorts(rows)
    if args.emit_inputs:
        group = selected if args.emit_inputs == "first" else select_disagreements(eligible, TEST)
        for row in group:
            case = {key: row[key] for key in ("id", "subject", "question", "options")}
            case["suggestions"] = [row["answers"][m] for m in ("gpt", "claude")]
            print(json.dumps(case, ensure_ascii=False, separators=(",", ":")))
        sys.exit(0)
    print(json.dumps({"source_rows": len(rows), "parity": parity, "live_ids": [r["id"] for r in selected],
                      "panels": {k: archive([r for r in eligible if r["subject"] in subjects])
                                 for k, subjects in (("first", DEV), ("confirmation", TEST))}}, indent=2))
