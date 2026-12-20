"""Offline Mini Crosswords replay. Supply the three pinned Tree of Thoughts files."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

from crossings import BLANK, WORD, board_ballot, combine, entries, grade, word_support

HERE = Path(__file__).resolve().parent
BLOBS = {
    "puzzles": "f56b583c19d3d39bf9ae6b318a16df3aabe1c7e8",
    "historic": "b0cdc5b12ec5367e8cd96fdfe01c2ac6203e0dd6",
    "samples": "0e10af90f718d042644c641649f91727013ff506",
}
MODELS = {"large": "qwen3-coder-next:q4_K_M", "peer": "qwen3-coder:30b"}
DIGESTS = {"large": "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074",
           "peer": "06c1097efce0431c2045fe7b2e5108366e43bee1b4603a7aded8f21689e90bca"}
ARMS = ("direct", "Ah", "Av", "Bh", "Bv")
LOCAL_ARMS = {
    "large_direct": [("large", "direct")], "peer_direct": [("peer", "direct")],
    "large_A": [("large", "A")], "peer_A": [("peer", "A")],
    "large_AB": [("large", "A"), ("large", "B")], "peer_AB": [("peer", "A"), ("peer", "B")],
    "mixed": [("large", "A"), ("peer", "B")], "reverse": [("peer", "A"), ("large", "B")],
}
ROSTER_SHA = "30f88519ab808bcff49b2a301f28bf320cb310c847a9700a6a8183371c2502cc"


def compact(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def source(path, name):
    raw = path.read_bytes()
    blob = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    require(blob == BLOBS[name], "wrong source blob: " + name)
    return json.loads(raw)


def request_key(prompts, size, arm, clues):
    if arm == "direct":
        system = prompts["direct"]
        inputs = {"across": clues[:5], "down": clues[5:]}
    else:
        system = prompts[arm[0]]
        inputs = {"clues": clues[:5] if arm[1] == "h" else clues[5:]}
    messages = [{"role": "system", "content": system}, {"role": "user", "content": compact(inputs).decode()}]
    return messages_key(size, messages)


def messages_key(size, messages):
    return sha(compact({"model": MODELS[size], "messages": messages, "response_format": {"type": "json_object"},
                        "temperature": 0, "seed": 41, "max_tokens": 240, "stream": False}))


def normalize(text, reason, arm):
    """Unfinished/malformed completions stay in the denominator. Preserve missing ranks."""
    try:
        obj = json.loads(text) if reason == "stop" else None
    except ValueError:
        obj = None
    direct = arm == "direct"
    value = obj.get("rows" if direct else "candidates") if isinstance(obj, dict) else None
    slots = value[:5] if isinstance(value, list) else []
    slots += [None] * (5 - len(slots))

    def word(v):
        if isinstance(v, str) and v.strip().isascii() and WORD.fullmatch(v.strip().upper()):
            return v.strip().upper()
        return None

    if direct:
        return [word(v) or BLANK for v in slots]
    return [[word(v) for v in slot[:3]] if isinstance(slot, list) else [] for slot in slots]


def validate_slots(r, arm):
    require(r["reason"] in ("stop", "length") and all(type(r[k]) is int and r[k] >= 0 for k in ("input", "output")), "invalid usage/stop")
    slots = r["slots"]
    require(isinstance(slots, list) and len(slots) == 5, "five slots required")
    if arm == "direct":
        require(all(isinstance(w, str) and (w == BLANK or WORD.fullmatch(w)) for w in slots), "invalid grid")
    else:
        word_support([slots + [[] for _ in range(5)]])
    if r["reason"] != "stop":
        require(slots == normalize("", r["reason"], arm), "unfinished completion produced a vote")


def historic_board(text):
    rows = [BLANK] * 5
    for i, line in enumerate(text.split("Output:\n")[-1].strip().split("\n")[-5:]):
        word = "".join(line.split(" ")[:5]).ljust(5, "_")
        if len(word) == 5:
            rows[i] = word.upper()
    return rows


def panel_predictions(row, log):
    runs = row["runs"]
    boards = {}
    pools = {}
    for size in MODELS:
        boards[size + "_direct"] = runs[size]["direct"]["slots"]

    def ballot(size, prompt):
        return runs[size][prompt + "h"]["slots"] + runs[size][prompt + "v"]["slots"]

    for name, choices in LOCAL_ARMS.items():
        if name not in boards:
            pools[name] = [ballot(*choice) for choice in choices]
    if log is not None:
        samples = [historic_board(text) for text in log["ys"][:4]]
        require(len(samples) == 4, "four archived samples required")
        boards["gpt4_first"] = samples[0]
        pools["gpt4_four"] = [board_ballot(b) for b in samples]
        pools["hybrid"] = [ballot("large", "A"), *(board_ballot(b) for b in samples[:2])]
    boards.update((name, combine(ballots)) for name, ballots in pools.items())
    return boards, pools


def replay(data, puzzles, historic, samples, prompts):
    roster = []
    logs = {s["idx"]: s for s in samples}
    for row in data:
        index = row["source_index"]
        clues = puzzles[index][0]
        require(row["id"] == sha(("crossword-crossings-v1/" + "\n".join(clues)).encode()), "clue identity mismatch")
        item = {"id": row["id"], "source_index": index, "clues": clues, "panel": row["panel"]}
        if row["panel"] == "historical":
            k = row["historic_index"]
            require(historic[k] == puzzles[index] and k in logs, "historical alignment mismatch")
            item["historic_index"] = k
        roster.append(item)
        require(set(row["runs"]) == set(MODELS), "model missing")
        for size, runs in row["runs"].items():
            require(set(runs) == set(ARMS), "arm missing")
            for arm, r in runs.items():
                require(r["request"] == request_key(prompts, size, arm, clues), "input fingerprint mismatch")
                validate_slots(r, arm)
    require(sha(compact(roster)) == ROSTER_SHA, "panel is incomplete, reordered or changed")

    # Seal every candidate grid before looking up any reference letters.
    predictions = [(row, *panel_predictions(row, logs[row["historic_index"]] if "historic_index" in row else None))
                   for row in data]
    totals = defaultdict(lambda: defaultdict(Counter))
    pairs = defaultdict(lambda: defaultdict(Counter))
    flips = defaultdict(lambda: defaultdict(list))
    for row, boards, pools in predictions:
        panel = row["panel"]
        gold = "".join(puzzles[row["source_index"]][1]).upper()
        answer = [gold[i:i + 5] for i in range(0, 25, 5)]
        expected = entries(answer)
        scores = {name: grade(b, answer) for name, b in boards.items()}
        if "historic_index" in row:
            log = logs[row["historic_index"]]
            require(len(log["ys"]) == len(log["infos"]) == 10, "incomplete archive")
            for text, info in zip(log["ys"], log["infos"]):
                g = grade(historic_board(text), answer)
                require((g["grids"], g["words"]/10, g["letters"]/25) == (info["r_game"], info["r_word"], info["r_letter"]),
                        "official sample scores differ")
        for arm, score in scores.items():
            tally = totals[panel][arm]
            tally.update(score)
            tally["puzzles"] += 1
            choices = LOCAL_ARMS.get(arm, [("large", "A")] if arm == "hybrid" else [])
            for size, strategy in choices:
                for key in (["direct"] if strategy == "direct" else [strategy + "h", strategy + "v"]):
                    receipt = row["runs"][size][key]
                    tally["local_calls"] += 1
                    tally["input_tokens"] += receipt["input"]
                    tally["output_tokens"] += receipt["output"]
            if arm in ("gpt4_first", "gpt4_four", "hybrid"):
                tally["archived_completions"] += {"gpt4_first": 1, "gpt4_four": 4, "hybrid": 2}[arm]
            if arm in pools:
                tally["covered_entries"] += sum(word in options for word, options in zip(expected, word_support(pools[arm])))
            if arm == "mixed":
                continue
            diff = scores["mixed"]["grids"] - score["grids"]
            outcome = "rescues" if diff > 0 else "harms" if diff < 0 else "ties"
            pairs[panel][arm][outcome] += 1
            for metric in ("words", "letters"):
                delta = scores["mixed"][metric] - score[metric]
                key = "gain" if delta > 0 else "loss" if delta < 0 else "tie"
                pairs[panel][arm][metric + "_" + key] += 1
            if diff:
                flips[panel][arm].append([row["source_index"], outcome])
    return {"totals": totals, "mixed_vs": pairs, "grid_changes": flips,
            "prediction_sha256": sha(compact([boards for _, boards, _ in predictions]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in BLOBS:
        parser.add_argument("--" + key, required=True, type=Path)
    args = parser.parse_args()
    data = [json.loads(line) for line in (HERE / "ballots.jsonl").read_text().splitlines()]
    result = replay(data, **{k: source(getattr(args, k), k) for k in BLOBS},
                    prompts=json.loads((HERE / "prompts.json").read_text()))
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
