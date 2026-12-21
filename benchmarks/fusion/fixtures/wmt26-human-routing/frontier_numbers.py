"""Replay the source-number check on modern translations graded on the same human review screen."""
import argparse
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
from statistics import mean

from mqm_numbers import decide
from replay import filtered_release, paired_interval
from submitted_workflows import average_reviewers, paired_screens

MODELS = ("Gemini 3.1 Pro", "GPT 5.5")


class ScreenText(HTMLParser):
    """Read displayed text only. A media asset requires evidence this archive replay cannot inspect."""

    def __init__(self):
        super().__init__()
        self.parts = []
        self.media = False
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"img", "video", "audio", "canvas", "iframe", "object", "embed", "svg", "picture"}:
            self.media = True
        if tag in {"style", "script", "template", "head"}:
            self.hidden += 1
        if tag in {"br", "div", "li", "p", "tr", "td", "th"}:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in {"style", "script", "template", "head"} and self.hidden:
            self.hidden -= 1
        if tag in {"div", "li", "p", "tr", "td", "th"}:
            self.parts.append(" ")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def screen_text(html):
    reader = ScreenText()
    reader.feed(html)
    reader.close()
    return None if reader.media else "".join(reader.parts)


def joint_sources(official, filtered):
    _, displayed, rejected = official["extract_item_system_evidence"](filtered)
    if any(rejected.values()):
        raise ValueError("Retained rating lacks a displayed translation")
    joint = paired_screens(official, filtered, None, displayed, comparisons_for=lambda *_: {"pair": MODELS})["pair"]
    sources = {}
    for raw_direction, lines in filtered.items():
        direction = official["normalise_direction"](raw_direction)
        for line in lines:
            for item in line["item"]:
                domain, name, index = official["split_item_id"](item["item_id"])
                key = direction, domain + "_###_" + name, index
                if key in joint:
                    source = item["src"]
                    if not isinstance(source, str) or sources.setdefault(key, source) != source:
                        raise ValueError("Inconsistent displayed source for joint review")
    return joint, sources, displayed


def compare(official, filtered):
    joint, sources, displayed = joint_sources(official, filtered)
    results = {}
    for first, peer in (MODELS, MODELS[::-1]):
        rows = []
        counts = Counter()
        for key, editors in joint.items():
            src, a, b = (screen_text(raw) for raw in (sources[key], displayed[(*key, first)], displayed[(*key, peer)]))
            if None in (src, a, b):
                counts["excluded_media_items"] += 1
                continue
            check, switch, year = decide(src, a, b)
            counts["peer_checks"] += check
            counts["year_peer_checks"] += check and year
            choices = {"first": first, "peer": peer, "swap": peer if switch else first,
                       "year": peer if switch and year else first}
            answers = average_reviewers(editors)
            # These two upper bounds see final grades. They never participate in the tested rule.
            best = peer if answers[peer]["score"] > answers[first]["score"] else first
            choices.update(oracle=best, gate_oracle=best if check else first)
            rows.append(dict(direction=key[0], doc=key[1], choices=choices, answers=answers))
        report = {}
        for arm in ("first", "peer", "swap", "year", "gate_oracle", "oracle"):
            values = [r["answers"][r["choices"][arm]] for r in rows]
            base = [r["answers"][first] for r in rows]
            report[arm] = dict(score=round(mean(v["score"] for v in values), 4),
                               flags=sum(v["major"] > 0 for v in values),
                               selected_peer=sum(r["choices"][arm] == peer for r in rows),
                               better=sum(v["score"] > b["score"] for v, b in zip(values, base)),
                               worse=sum(v["score"] < b["score"] for v, b in zip(values, base)),
                               interval=paired_interval(rows, arm, "first"))
        results[first] = dict(segments=len(rows), documents=len({r["doc"] for r in rows}),
                              joint_items=len(joint), directions=len({r["direction"] for r in rows}), **counts, arms=report)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(*filtered_release(args.annotations, args.builder)), indent=2))
