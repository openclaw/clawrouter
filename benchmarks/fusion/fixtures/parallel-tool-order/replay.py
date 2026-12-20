"""Replay native Qwen requests before and after ordering independent tool replies."""

import argparse
import hashlib
import json
import subprocess
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

MODELS = {"large": "qwen3-coder-next:q4_K_M", "peer": "qwen3-coder:30b"}
PANELS = {"initial": ("files", "zones"), "transfer": ("dirs", "winter")}
PAIRS = Path(__file__).with_name("pairs.jsonl")


def wire(model, messages):
    return {
        "model": MODELS[model],
        "messages": messages,
        "response_format": {"type": "json_object"},
        "temperature": 0,
        "seed": 41,
        "max_tokens": 128,
        "stream": False,
    }


def digest(request):
    encoded = json.dumps(request, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def declaration_order(messages):
    if [m["role"] for m in messages] != ["user", "assistant", "tool", "tool"]:
        raise ValueError("expected one complete two-call exchange")
    calls = messages[1]["tool_calls"]
    ids = [c["id"] for c in calls]
    if len(ids) != 2 or any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != 2:
        raise ValueError("expected two distinct call IDs")
    if len({c["function"]["name"] for c in calls}) != 1:
        raise ValueError("expected repeated calls to one function")
    replies = {m["tool_call_id"]: m for m in messages[2:]}
    if set(replies) != set(ids):
        raise ValueError("tool replies do not match their declarations")
    return [*messages[:2], *(replies[i] for i in ids)]


def read_pairs():
    pairs = [json.loads(line) for line in PAIRS.read_text().splitlines()]
    roster = {(panel, f"{domain}-{i:02d}") for panel, domains in PANELS.items()
              for domain in domains for i in range(8)}
    if len(pairs) != len(roster) or {(p["panel"], p["pair"]) for p in pairs} != roster:
        raise ValueError("case roster differs from the two frozen panels")
    return pairs


def verify_source(pair, checkout):
    messages = pair["messages"]
    declaration_order(messages)
    calls = {call["id"]: call["function"] for call in messages[1]["tool_calls"]}
    for label, reply in zip(("A", "B"), messages[2:]):
        function = calls[reply["tool_call_id"]]
        args = json.loads(function["arguments"])
        if function["name"] == "utc_offset":
            stamp = datetime.fromisoformat(args["at"].replace("Z", "+00:00"))
            offset = stamp.astimezone(ZoneInfo(args["zone"])).utcoffset()
            field, value = "minutes", int(offset.total_seconds() // 60)
        else:
            revision = "dd8f6f1cda7a3512384be62fce3fc9b85f829a03"
            if args["revision"] != revision:
                raise ValueError("unexpected source revision")
            target = revision + ":" + args["path"]
            if function["name"] == "git_blob_size":
                field = "bytes"
                value = int(subprocess.check_output(["git", "-C", checkout, "cat-file", "-s", target]))
            elif function["name"] == "git_directory_entries":
                field = "entries"
                entries = subprocess.check_output(["git", "-C", checkout, "ls-tree", "--full-tree", "-z", target])
                value = entries.count(b"\0")
            else:
                raise ValueError("unknown fixture function")
        if json.loads(reply["content"]) != {field: value} or pair["expected"][label] != value:
            raise ValueError(f"source reading mismatch for {pair['pair']} {label}")


def exact(answer, expected):
    return (isinstance(answer, dict) and answer.keys() == expected.keys()
            and all(type(answer[k]) in (int, float) and answer[k] == v
                    for k, v in expected.items()))


def replay(pairs, emit=None):
    scores = defaultdict(lambda: defaultdict(Counter))
    for pair in pairs:
        original = pair["messages"]
        arrivals = {"AB": original, "BA": [*original[:2], *reversed(original[2:])]}
        for model in MODELS:
            attempts = pair["attempts"][model]
            by_hash = {}
            for order, messages in arrivals.items():
                request = wire(model, messages)
                key = digest(request)
                attempt = attempts[order]
                if key != attempt["request"] or key in by_hash:
                    raise ValueError(f"request binding mismatch for {pair['pair']} {model} {order}")
                by_hash[key] = attempt
                if emit == model:
                    print(json.dumps({"pair": pair["pair"], "arrival": order, "request": request}))
            stats = scores[pair["panel"]][model]
            for order, messages in arrivals.items():
                canonical = declaration_order(messages)
                normalized = by_hash[digest(wire(model, canonical))]
                direct = exact(attempts[order]["answer"], pair["expected"])
                ordered = exact(normalized["answer"], pair["expected"])
                stats.update(requests=1, reordered=int(messages != canonical),
                             direct=int(direct), declaration_order=int(ordered),
                             rescues=int(ordered and not direct), harms=int(direct and not ordered))
    return scores


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--emit", choices=MODELS, help="print each native request for this model as JSONL")
    parser.add_argument("--verify-source", metavar="CHECKOUT", help="recompute the values with Git and IANA zoneinfo")
    args = parser.parse_args()
    pairs = read_pairs()
    if args.verify_source:
        for pair in pairs:
            verify_source(pair, args.verify_source)
    scores = replay(pairs, args.emit)
    if args.emit is None:
        print(json.dumps(scores, indent=2))
