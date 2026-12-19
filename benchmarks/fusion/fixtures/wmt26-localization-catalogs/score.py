"""Report each worker pair on the same eligible catalogs and separate inspection/transfer slices."""
import json
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent


def mode_counts(rows, mode):
    first = peer = either = combined = joint = 0
    for row in rows:
        fields = row["fields"]
        left, right = [v == fields for v in row[mode]["usable"]]
        success = row[mode]["valid"]
        if (left or right) and not success:
            raise ValueError("a complete normalized worker was lost")
        first += left
        peer += right
        either += left or right
        combined += success
        joint += success and not (left or right)
    return {"first": first, "peer": peer, "either": either, "combined": combined, "joint_only": joint}


def summarize(rows):
    n = len(rows)
    if not n or len({r["id"] for r in rows}) != n:
        raise ValueError("missing or duplicate catalog")
    strict = [r["strict"] for r in rows]
    calls = sum(r["probed"] for r in strict)
    human = [rating for r in strict for rating in r["human"]]
    changed = [b - a for a, b, use_peer, _ in human if use_peer]
    usage = [r for r in rows if all(v is not None for v in r["tokens"])]
    tokens = None
    if usage:
        tokens = {name: [sum(r["tokens"][worker][k] for r in usage) for k in range(3)]
                  for worker, name in enumerate(("first", "peer"))}
        tokens["selected_calls"] = [sum(r["tokens"][0][k] + (r["tokens"][1][k] if r["strict"]["probed"] else 0)
                                        for r in usage) for k in range(3)]
    return {
        "catalogs": n, "source_families": len({r["doc"] for r in rows}),
        "targets": len({r["lang"] for r in rows}), "source_copy_pass": n,
        "intact_first": sum(r["raw"][0] for r in strict), "intact_peer": sum(r["raw"][1] for r in strict),
        "intact_either": sum(any(r["raw"]) for r in strict),
        "strict": mode_counts(rows, "strict"), "prefix": mode_counts(rows, "prefix"), "lines": mode_counts(rows, "lines"),
        "second_calls": calls, "logical_calls": n + calls,
        "mixed_catalogs": sum(0 < r["strict"]["peer_fields"] < r["fields"] for r in rows),
        "peer_fields_delivered": sum(r["peer_fields"] for r in strict),
        "fields_delivered": sum(r["fields"] for r in rows if r["strict"]["valid"]),
        "same_screen": {"fields": len(human), "screens": sum(w for _, _, _, w in human),
                        "first_mean": mean(a for a, _, _, _ in human) if human else None,
                        "peer_mean": mean(b for _, b, _, _ in human) if human else None,
                        "selected_mean": mean(b if used else a for a, b, used, _ in human) if human else None,
                        "peer_fields_rated": len(changed), "change_on_peer_fields": mean(changed) if changed else None},
        "compatible_token_records": len(usage), "token_counts": tokens,
    }


def report(rows, coverage, pairs):
    out = {}
    if {r["pair"] for r in rows} != set(range(len(pairs))):
        raise ValueError("unexpected or missing worker pair")
    for i, pair in enumerate(pairs):
        group = [r for r in rows if r["pair"] == i]
        if len(group) != coverage["eligible"]:
            raise ValueError("incomplete pinned pair")
        out[" → ".join(pair)] = {
            "all": summarize(group), "primary": summarize([r for r in group if r["lang"] != "arz_Arab"]),
            "inspection": summarize([r for r in group if r["lang"] == "arz_Arab"]),
            "japanese_korean": summarize([r for r in group if r["lang"] in ("jpn_Jpan", "kor_Hang")]),
        }
    return {"coverage": coverage, "pairs": out}


if __name__ == "__main__":
    rows = [json.loads(line) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps(report(rows, json.loads((HERE / "coverage.json").read_bytes()),
                            json.loads((HERE / "sources.json").read_bytes())["pairs"]), indent=2))
