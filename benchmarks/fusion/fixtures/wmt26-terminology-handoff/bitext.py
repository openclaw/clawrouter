"""Does a public source/translation example identify the best workflow for the rest of a document?"""
import argparse
from collections import defaultdict
import hashlib
import json
from math import comb
from pathlib import Path
import re
import subprocess
from statistics import mean
import unicodedata

from sacrebleu.metrics import CHRF
from replay import fetch_missing, interval, load, normalized, realized


HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / 'bitext-sources.json').read_bytes())


DOMAINS = ("machine-tool", "railways")
MODES = ("noterm", "sample")
GPT = "cuni-ufal-gpt-56-sol-dict-llm"
OPUS = "agentic-track2-opus-amazon-hyd"
METRIC = CHRF(beta=2, word_order=0)


def norm(s):
    return " ".join(unicodedata.normalize("NFC", s).split())


def public_examples(rows):
    variants = defaultdict(set)
    for row in rows:
        src, tgt = norm(row["es"]), norm(row["eu"])
        if not src or not tgt:
            raise ValueError("Empty public example")
        variants[src].add(tgt)
    return variants


def choose(evidence):
    return "opus" if evidence and mean(evidence) > 0 else "gpt"


def family_votes(documents, excluded):
    by_source = defaultdict(list)
    for doc in documents:
        for src, delta in doc["votes"].items():
            if src not in excluded:
                by_source[src].append(delta)
    return [mean(diffs) for diffs in by_source.values()]


def make_plans(domains):
    for domain, docs in domains.items():
        eligible = [doc for doc in docs if doc["votes"]]
        others = [doc for name, ds in domains.items() if name != domain for doc in ds]
        for doc in docs:
            within = family_votes([d for d in docs if d is not doc], doc["contains"])
            transfer = family_votes(others, doc["contains"])
            doc["choices"] = dict(gpt="gpt", opus="opus", reviewed=choose(list(doc["votes"].values())),
                                  rotated="gpt", domain=choose(within), transfer=choose(transfer))
            doc["within_training_families"] = len(within)
        for i, doc in enumerate(eligible):
            doc["choices"]["rotated"] = eligible[(i + 1) % len(eligible)]["choices"]["reviewed"]


def collect(read):
    public = {d: public_examples(read(f"data/public/track2/sample.{d}.eseu.json")) for d in DOMAINS}
    sources = {src for ex in public.values() for src in ex}
    patterns = {s: re.compile(r"(?<!\w)" + re.escape(s) + r"(?!\w)") for s in sources}
    modes = {m: {} for m in MODES}
    for d in DOMAINS:
        inputs = read(f"data/public/track2/text.{d}.eseu.json")
        for mode in MODES:
            gpt = read(f"data/submissions/{GPT}/track2/{GPT}.{mode}.{d}.eseu.json")
            opus = read(f"data/submissions/{OPUS}/track2/agentic_track2_opus_amazon-hyd.{mode}.{d}.eseu.json")
            docs = []
            for src, first, peer in zip(inputs, gpt, opus, strict=True):
                paras, firsts, peers = [s.split("\n") for s in (src, first, peer)]
                repeated, votes, includes = set(), {}, []
                for p, a, b in zip(paras, firsts, peers, strict=True):
                    key = norm(p)
                    matches = {s for s, pattern in patterns.items() if s == key or pattern.search(key)}
                    includes.append(bool(matches))
                    repeated.update(matches)
                    known = public[d].get(key, set())
                    if len(known) == 1 and key not in votes:
                        ref = [next(iter(known))]
                        votes[key] = METRIC.sentence_score(b, ref).score - METRIC.sentence_score(a, ref).score
                docs.append(dict(source=paras, gpt=firsts, opus=peers, votes=votes, contains=repeated, includes=includes))
            modes[mode][d] = docs
    return modes, {d: dict(families=len(ex), ambiguous=sum(len(v) != 1 for v in ex.values())) for d, ex in public.items()}


def grade(docs, reference):
    rows = []
    removed = 0
    for doc_id, (doc, gold) in enumerate(zip(docs, reference["documents"], strict=True)):
        paras = gold["paragraphs"]
        if doc["source"] != [p["source"] for p in paras]:
            raise ValueError("Reference source order differs")
        flagged = [any(s.get("seen_as_sample", False) for s in p.get("segments", [])) for p in paras]
        keep = [i for i,p in enumerate(paras) if p.get("reference") is not None and not doc["includes"][i] and not flagged[i]]
        if not keep:
            removed += 1
            continue
        ref = "\n".join(paras[i]["reference"] for i in keep)
        grades = {}
        for name in ("gpt", "opus"):
            text = "\n".join(doc[name][i] for i in keep)
            hits = [realized(paras[i], doc[name][i]) for i in keep]
            grades[name] = dict(chrf=METRIC.sentence_score(text, [ref]).score,
                                hits=sum(h for h,_ in hits), total=sum(n for _,n in hits))
        rows.append(dict(doc_id=doc_id, kept=keep, calibrated=bool(doc["votes"]), novel=not any(doc["includes"]) and not any(flagged),
                         paragraphs=len(keep), choices=doc["choices"], grades=grades))
    return rows, removed


def summarize(rows):
    if not rows:
        return {"documents": 0}
    arms = {}
    for name in rows[0]["choices"]:
        vals = [r["grades"][r["choices"][name]] for r in rows]
        delta = [v["chrf"] - r["grades"]["gpt"]["chrf"] for r, v in zip(rows, vals)]
        arms[name] = dict(chrf=mean(v["chrf"] for v in vals), delta=mean(delta), interval=interval(delta),
                          opus_docs=sum(r["choices"][name] == "opus" for r in rows),
                          higher=sum(x>0 for x in delta), lower=sum(x<0 for x in delta), ties=delta.count(0),
                          hits=sum(v["hits"] for v in vals), total=sum(v["total"] for v in vals))
    return dict(documents=len(rows), paragraphs=sum(r["paragraphs"] for r in rows), arms=arms)


def select_examples(read):
    selected = {}
    for domain in DOMAINS:
        raw = read(f"data/public/track2/sample.{domain}.eseu.json")
        examples = []
        seen = set()
        for row in raw:
            key = (normalized(row["es"]), normalized(row["eu"]))
            if key not in seen:
                seen.add(key)
                examples.append(dict(source=row["es"], target=row["eu"]))
        documents = [s.split("\n") for s in read(f"data/public/track2/text.{domain}.eseu.json")]
        plans = json.loads(subprocess.check_output(["node", HERE / "retrieve.mjs"],
                           input=json.dumps(dict(examples=examples, documents=documents)), text=True))
        selected[domain] = examples, plans
    return selected


def term_availability(rows, reference, examples, plans):
    targets = [normalized(e["target"]) for e in examples]
    total = matched = distractor = requests = turns = 0
    with_form = {}
    random_expected = 0.0
    for row in rows:
        doc_id = row["doc_id"]
        for i in row["kept"]:
            choices = plans[doc_id][i]
            rotated = [(j + len(examples) // 2) % len(examples) for j in choices]
            requests += bool(choices)
            turns += len(choices)
            paragraph = reference["documents"][doc_id]["paragraphs"][i]
            for segment in paragraph.get("segments", []):
                for term in segment.get("terms", []):
                    if not term.get("target_inflected"):
                        continue
                    form = normalized(term["target_inflected"])
                    if form not in with_form:
                        pattern = re.compile(r"(?<!\w)" + re.escape(form) + r"(?!\w)")
                        with_form[form] = {j for j, text in enumerate(targets) if pattern.search(text)}
                    available = with_form[form]
                    total += 1
                    matched += not available.isdisjoint(choices)
                    distractor += not available.isdisjoint(rotated)
                    k = len(choices)
                    random_expected += 1 - comb(len(targets) - len(available), k) / comb(len(targets), k)
    return dict(paragraphs=sum(r["paragraphs"] for r in rows), with_examples=requests, examples_supplied=turns,
                occurrences=total, selected=matched, rotated=distractor, uniform_expected=random_expected)


def paired_guidance(modes):
    result = {}
    pairs = []
    for domain in DOMAINS:
        for base, guided in zip(modes["noterm"][domain], modes["sample"][domain], strict=True):
            if (base["doc_id"], base["kept"], base["novel"]) != (guided["doc_id"], guided["kept"], guided["novel"]):
                raise ValueError("Paired guidance cohorts differ")
            pairs.append((domain, base, guided))
    for group in (*DOMAINS, "all", "no_sample"):
        relevant = [(a, b) for domain, a, b in pairs if group == domain or group == "all" or group == "no_sample" and a["novel"]]
        result[group] = {"documents": len(relevant)}
        for model in ("gpt", "opus"):
            delta = [b["grades"][model]["chrf"] - a["grades"][model]["chrf"] for a, b in relevant]
            if delta:
                result[group][model] = dict(delta=mean(delta), interval=interval(delta))
    return result


def evaluate(read):
    modes, examples = collect(read)
    for domains in modes.values():
        make_plans(domains)
    frozen = {m: {d: [r["choices"] for r in ds] for d, ds in domains.items()} for m, domains in modes.items()}
    seal = hashlib.sha256(json.dumps(frozen, sort_keys=True).encode()).hexdigest()
    retrieved = select_examples(read)
    choices = {d: plans for d, (_, plans) in retrieved.items()}
    retrieval_digest = hashlib.sha256(json.dumps(choices, sort_keys=True).encode()).hexdigest()
    references = {d: read(f"data/unified/vicomtech.{d}.eseu.track2.json") for d in DOMAINS}
    results = {}
    graded = {m: {} for m in MODES}
    for m, domains in modes.items():
        merged = []
        detail = {}
        for d, docs in domains.items():
            rows, removed = grade(docs, references[d])
            graded[m][d] = rows
            merged.extend(rows)
            detail[d] = dict(examples=examples[d], costed_docs=len(docs), no_fresh_paragraphs=removed,
                             extra_doc_outputs=sum(bool(doc["votes"]) for doc in docs),
                             empty_candidate_paragraphs={k:sum(not t.strip() for doc in docs for t in doc[k]) for k in ("gpt","opus")},
                             calibration_families=len({s for r in docs for s in r["votes"]}),
                             calibration_pairs=sum(len(doc["votes"]) for doc in docs),
                             min_within_training=min(doc["within_training_families"] for doc in docs),
                             all=summarize(rows), calibrated=summarize([r for r in rows if r["calibrated"]]),
                             no_sample=summarize([r for r in rows if r["novel"]]))
        results[m] = dict(domains=detail, all=summarize(merged), calibrated=summarize([r for r in merged if r["calibrated"]]),
                          no_sample=summarize([r for r in merged if r["novel"]]))
    return dict(choices_sha256=seal, retrieval_sha256=retrieval_digest, modes=results, guidance=paired_guidance(graded),
                availability={d: term_availability(graded["noterm"][d], references[d], *retrieved[d]) for d in DOMAINS})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("--fetch", action="store_true", help="fetch missing pinned release files")
    args = parser.parse_args()
    if args.fetch:
        fetch_missing(args.release, SOURCES)
    print(json.dumps(evaluate(lambda name: load(args.release, name, SOURCES)), indent=2))


if __name__ == "__main__":
    main()
