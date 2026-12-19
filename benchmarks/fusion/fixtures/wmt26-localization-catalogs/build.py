"""Verify native catalog selection against the original WMT submissions and scoped human ratings."""
import argparse
from collections import defaultdict
import hashlib
import importlib.util
import json
import re
import subprocess
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
META = json.loads((HERE / "sources.json").read_bytes())
PAIRS = META["pairs"]
MODEL_NAMES = sorted({m for pair in PAIRS for m in pair})
module = importlib.util.spec_from_file_location("wmt_segments", HERE.parent / "wmt26-software-placeholders" / "build.py")
segments = importlib.util.module_from_spec(module)
module.loader.exec_module(segments)
DECODER = json.JSONDecoder()
JSON_WS = " \t\r\n"
UNFINISHED = re.compile(r'"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*(?:\\(?:u[0-9a-fA-F]{0,3})?)?\Z')


def read_flat(text, recover=False):
    """Use Python's JSON decoder for each member, rejecting ambiguous or malformed suffixes."""
    if not isinstance(text, str):
        return None, False
    rest = text.lstrip(JSON_WS)
    closed_fence = True
    if rest.startswith("```"):
        opening = re.match(r"```json[ \t]*\r?\n", rest)
        if not opening:
            return None, False
        rest = rest[opening.end():]
        closing = re.search(r"\r?\n```[ \t\r\n]*\Z", rest)
        if closing:
            rest = rest[:closing.start()]
        else:
            if not recover:
                return None, False
            closed_fence = False
    if not rest.startswith("{"):
        return None, False
    rest = rest[1:].lstrip(JSON_WS)
    fields = {}
    after_comma = False
    while True:
        if not rest:
            return (fields if recover else None), False
        if rest.startswith("}"):
            if rest[1:].strip(JSON_WS):
                return None, False
            complete = closed_fence and not after_comma
            return (fields if complete or recover else None), complete
        for stage in ("key", "value"):
            try:
                value, end = DECODER.raw_decode(rest)
            except ValueError:
                return (fields if recover and (not rest or UNFINISHED.fullmatch(rest)) else None), False
            if not isinstance(value, str):
                return None, False
            rest = rest[end:].lstrip(JSON_WS)
            if stage == "key":
                key = value
                if key in fields:
                    return None, False
                if not rest:
                    return (fields if recover else None), False
                if not rest.startswith(":"):
                    return None, False
                rest = rest[1:].lstrip(JSON_WS)
        fields[key] = value
        after_comma = rest.startswith(",")
        if after_comma:
            rest = rest[1:].lstrip(JSON_WS)
        elif rest and not rest.startswith("}"):
            return None, False


def read_lines(text, *, require_closed=False):
    """Exploratory control for independently decodable entries on physical lines."""
    lines = [line.strip(JSON_WS) for line in text.split("\n") if line.strip(JSON_WS)]
    if lines and lines[0] == "```json":
        lines = lines[1:]
        if lines and lines[-1] == "```":
            lines.pop()
        elif require_closed:
            return None
    if not lines or lines.pop(0) != "{":
        return None
    if lines and lines[-1] == "}":
        lines.pop()
    elif require_closed:
        return None
    fields, seen = {}, set()
    for line in lines:
        try:
            key, end = DECODER.raw_decode(line)
        except ValueError:
            return None
        tail = line[end:].lstrip(JSON_WS)
        if not isinstance(key, str) or key in seen or not tail.startswith(":"):
            return None
        seen.add(key)
        tail = tail[1:].lstrip(JSON_WS)
        if not tail.startswith('"'):
            return None
        try:
            value, end = DECODER.raw_decode(tail)
        except ValueError:
            continue
        if tail[end:].strip(JSON_WS) not in ("", ","):
            return None
        fields[key] = value
    return fields


def exploratory(source, texts, line_layout):
    controls_by_mode = {}
    valid = [controls(source, text, True)[1] for text in texts]
    for mode in ("prefix", "lines"):
        if mode == "lines" and line_layout:
            for text, fields in zip(texts, valid):
                for k, v in (read_lines(text) or {}).items():
                    if k in source and v.strip() and segments.names(source[k]) == segments.names(v):
                        if k in fields and fields[k] != v:
                            raise ValueError("conflicting recovered field")
                        fields[k] = v
        first, peer = valid
        controls_by_mode[mode] = {"usable": [len(first), len(peer)], "valid": (first.keys() | peer.keys()) == source.keys()}
    return controls_by_mode


def controls(source, text, recover):
    fields, complete = read_flat(text, recover)
    provided = fields or {}
    valid = {k: provided[k] for k in source if k in provided and provided[k].strip()
             and segments.names(source[k]) == segments.names(provided[k])}
    return provided, valid, complete and valid.keys() == source.keys() == provided.keys()


def singleton(text):
    member, _ = read_flat("{" + text.strip().removesuffix(",") + "}")
    return member if member is not None and len(member) == 1 else {}


def votes_for_keys(rows, source, first, peer, a, b):
    """Join only exact, different texts on the same native key and same rating screen."""
    votes = defaultdict(list)
    seen = set()
    for row in rows:
        seg = row["src"]
        member = singleton(seg)
        if member:
            key, value = next(iter(member.items()))
            if source.get(key) != value:
                continue
        else:
            keys = [k for k, v in source.items() if v == seg]
            if len(keys) != 1:
                continue
            key = keys[0]
        if key not in first or key not in peer or first[key] == peer[key]:
            continue
        hyps = json.loads(row["hyps"])
        def same(name, value):
            text = hyps.get(name)
            return isinstance(text, str) and (text == value or singleton(text) == {key: value})
        if not same(a, first[key]) or not same(b, peer[key]):
            continue
        for entry in json.loads(row["ground_truth__record"]) if row["ground_truth__record"] else []:
            for screen in entry["screens"]:
                pair = [screen["task2_pred"].get(m) for m in (a, b)]
                if None in pair:
                    continue
                if not all(type(x) in (int, float) and 0 <= x <= 100 for x in pair):
                    raise ValueError("invalid human grade")
                identity = (key, screen["screen_id"], screen["annotator_id"])
                if identity in seen:
                    raise ValueError("duplicate field and rating screen")
                seen.add(identity)
                votes[key].append(pair)
    return votes


def run_mode(source, raw_first, raw_peer, a, b, rows, observed):
    first, good_first, raw_ok = controls(source, raw_first, False)
    peer, good_peer, peer_ok = controls(source, raw_peer, False)
    result = observed["result"]
    missing = source.keys() - good_first.keys()
    passed = missing <= good_peer.keys()
    if (set(observed["requestedKeys"]) != missing or result["peerRequested"] != bool(missing)
            or result["valid"] != passed or result["firstUsable"] != len(good_first)
            or observed["first"][1] != len(good_first) or observed["peer"][1] != len(good_peer)
            or result["peerUsed"] != (len(missing) if passed else 0)):
        raise ValueError("independent keyed selection disagrees")
    if (observed["first"][0] == "first") != raw_ok or (observed["peer"][0] == "first") != peer_ok:
        raise ValueError("unexpected intact original decision")
    if passed:
        out, complete = read_flat(result["text"])
        wanted = {k: good_first[k] if k in good_first else good_peer[k] for k in source}
        if not complete or out != wanted:
            raise ValueError("invalid reconstructed map or lost original value")
        if any(segments.render_check(out[k], segments.names(v)) != "pass" for k, v in source.items()):
            raise ValueError("final field failed independent renderer")
    elif result["text"] != raw_first:
        raise ValueError("unresolved result exposed a partial catalog")
    votes = votes_for_keys(rows, source, first, peer, a, b) if passed else {}
    human = []
    for k, ratings in votes.items():
        human.append([mean(x for x, _ in ratings), mean(y for _, y in ratings), k in missing, len(ratings)])
    return {"raw": [raw_ok, peer_ok], "usable": [len(good_first), len(good_peer)],
            "probed": bool(missing), "valid": passed, "peer_fields": result["peerUsed"], "human": human}


def rows_by_document(segment_rows):
    segments_by_doc = defaultdict(list)
    for row in segment_rows:
        _, src, tgt, domain, doc, _ = row["item_id"].split("_###_")
        segments_by_doc["_###_".join(("WMT26", domain, src, tgt, doc))].append(row)
    return segments_by_doc


def project(documents, segment_rows):
    segments_by_doc = rows_by_document(segment_rows)
    work, requests = [], []
    coverage = {"software_documents": len(documents), "eligible": 0}
    for doc_id, row in documents.items():
        source, complete = read_flat(row["src"])
        if not complete or not source or not all(v.strip() and segments.names(v) is not None for v in source.values()):
            continue
        if any(segments.render_check(value, segments.names(value)) != "pass" for value in source.values()):
            raise ValueError("source copy failed renderer control")
        coverage["eligible"] += 1
        for i, (a, b) in enumerate(PAIRS):
            first, peer = (row.get(m, {}).get("hypothesis") for m in (a, b))
            if not all(isinstance(v, str) and v.strip() for v in (first, peer)):
                continue
            work.append((doc_id, row, i, source))
            requests.append({"source": row["src"], "first": first, "peer": peer})
    cases = []
    # Keep each subprocess input/output bounded even for long original documents.
    for start in range(0, len(work), 24):
        batch = requests[start:start + 24]
        observed = json.loads(subprocess.check_output(["node", str(HERE / "check.mjs")], input=json.dumps(batch).encode()))
        for (id_, row, i, source), req, checked in zip(work[start:start + 24], batch, observed, strict=True):
            a, b = PAIRS[i]
            strict = run_mode(source, req["first"], req["peer"], a, b, segments_by_doc[id_], checked)
            recovered = exploratory(source, (req["first"], req["peer"]), read_lines(req["source"], require_closed=True) == source)
            tokens = []
            for m in (a, b):
                usage = row[m]["tokens"]
                keys = ("input_tokens", "output_tokens", "thinking_tokens")
                tokens.append([usage[k] for k in keys] if all(type(usage.get(k)) is int and usage[k] >= 0 for k in keys) else None)
            cases.append({"id": segments.digest(id_), "doc": segments.digest(id_.split("_###_")[-1]), "lang": row["lang"],
                          "pair": i, "fields": len(source), "tokens": tokens, "strict": strict, **recovered})
    return sorted(cases, key=lambda r: (r["pair"], r["id"])), coverage


def read_documents(path, models=MODEL_NAMES):
    documents = {}
    for file in ["data/wmt26-genmt.jsonl"] + [f"data/systems/{name}.jsonl" for name in models]:
        spec = META["files"][file]
        count = 0
        digest = hashlib.sha1(f'blob {spec["size"]}\0'.encode())
        with (path / file).open("rb") as stream:
            for line in stream:
                count += len(line)
                digest.update(line)
                row = json.loads(line)
                key = row["doc_id"]
                if file == "data/wmt26-genmt.jsonl":
                    if row["domain"] == "software" and row["src_lang"].startswith("eng"):
                        if key in documents:
                            raise ValueError("duplicate source")
                        documents[key] = {"src": row["src_text"], "lang": row["tgt_lang"]}
                elif key in documents:
                    model = Path(file).stem
                    if model in documents[key]:
                        raise ValueError("duplicate submission")
                    meta = row.get("metadata") or {}
                    tokens = {k: v for k, v in meta.items() if "token" in k and type(v) in (int, float)}
                    if isinstance(meta.get("usage"), dict):
                        tokens.update({k: v for k, v in meta["usage"].items() if "token" in k and type(v) in (int, float)})
                    documents[key][model] = {"hypothesis": row["hypothesis"], "tokens": tokens}
        if count != spec["size"] or digest.hexdigest() != spec["blob"]:
            raise ValueError("submission digest mismatch")
    return documents


def verified_parquet(path):
    import pyarrow.parquet as pq
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != segments.SPEC["sha256"]:
            raise ValueError("wrong grand release")
    return pq.ParquetFile(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("general_mt", type=Path)
    parser.add_argument("grand", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    cases, coverage = project(read_documents(args.general_mt), segments.software_rows(verified_parquet(args.grand)))
    segments.write_result(cases, coverage, args.output)
