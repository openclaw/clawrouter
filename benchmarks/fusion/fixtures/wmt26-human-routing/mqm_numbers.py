"""Use published human ratings for intact GPT-4 and Claude 3.5 outputs selected by a source-number check."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re

from mqm_openings import PAIR, parse_annotations, read_release

NUMBER = re.compile(r"[0-9]+(?:[.,][0-9]+)*")


def parse_texts_and_ratings(rows):
    texts = defaultdict(dict)

    def record_text():
        for row in rows:
            system = row["system"]
            if system not in PAIR:
                continue
            key = (row["doc"], int(row["docSegId"]))
            src, tgt = (row[field].replace("<v>", "").replace("</v>", "") for field in ("source", "target"))
            text = (row["globalSegId"], src, tgt)
            if texts[key].setdefault(system, text) != text:
                raise ValueError("Inconsistent source or translation across annotations")
            yield row

    groups = parse_annotations(record_text())
    for (doc, i), models in texts.items():
        if len({text[:2] for text in models.values()}) != 1:
            raise ValueError("Different source segment for the two systems")
        for name, (_, source, target) in models.items():
            groups[doc][i][name].update(source=source, target=target)
    return groups


def decide(source, first, second):
    wanted, actual = NUMBER.findall(source), NUMBER.findall(first)
    check = bool(wanted) and actual != wanted
    missing_year = any(len(n) == 4 and n.isascii() and n.isdigit() and 1000 <= int(n) <= 2099
                       and n not in actual for n in wanted)
    switch = check and NUMBER.findall(second) == wanted
    return check, switch, missing_year


def tally(rows, first, peer):
    count = Counter()
    for answers in rows:
        a, b = answers[first], answers[peer]
        check, switch, year = decide(a["source"], a["target"], b["target"])
        count["segments"] += 1
        count["peer_checks"] += check
        count["year_peer_checks"] += check and year
        for name, chosen in (("first", False), ("peer", True), ("swap", switch), ("year", switch and year)):
            errors = (b if chosen else a)["major"]
            count[name + "_flagged"] += errors > 0
            count[name + "_errors"] += errors
            count[name + "_selections_of_peer"] += chosen
            count[name + "_rescues"] += a["major"] > 0 and errors == 0
            count[name + "_regressions"] += a["major"] == 0 and errors > 0
    return dict(count)


def evaluate(groups):
    rows = [(direction, answers) for (direction, _), segments in groups.items()
            for answers in segments.values() if set(answers) == set(PAIR)]
    scopes = {d: [a for direction, a in rows if direction == d] for d in sorted({d for d, _ in rows})}
    scopes["all"] = [a for _, a in rows]
    scopes["same_rater"] = [a for _, a in rows if a[PAIR[0]]["editor"] == a[PAIR[1]]["editor"]]
    return {k: {first: tally(items, first, peer) for first, peer in (PAIR, PAIR[::-1])} for k, items in scopes.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(read_release(args.directory, parse_texts_and_ratings)), indent=2))
