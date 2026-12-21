"""Answer one supplied source-indexed list question with pinned local models."""

import argparse
import json
from functools import partial
from pathlib import Path

from qampari import FAMILIES, cost, native_batch, request, split_docs
from source_maps import join_shards, unique_object
from synthesize import checked_run


def load_input(path):
    data = json.loads(path.read_text(), object_pairs_hook=unique_object)
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("question"), str)
        or not data["question"].strip()
    ):
        raise ValueError("expected a nonempty question")
    docs = data.get("sources")
    if (
        not isinstance(docs, dict)
        or not docs
        or any(
            not sid.strip() or not isinstance(text, str) or not text.strip()
            for sid, text in docs.items()
        )
    ):
        raise ValueError(
            "expected a nonempty mapping from unique source IDs to passage text"
        )
    return data["question"], docs


def solve(item, journal, readers):
    question, docs = item
    fallback_family = "llama" if tuple(readers) == ("llama", "llama") else "qwen"
    notes = {}
    joined = None
    if len(docs) > 1:
        parts = [split_docs(docs, i) for i in (0, 1)]
        planned = [
            (i, request(FAMILIES[family], question, parts[i], 160))
            for i, family in enumerate(readers)
        ]
        notes = native_batch(planned, journal)
        joined = join_shards(
            [(part, notes[i]["answer"]) for i, part in enumerate(parts)]
        )
    charged = list(notes.values())
    if joined is not None:
        route = "joined"
        answer = json.dumps(joined, ensure_ascii=False)
    else:
        route = "fallback" if notes else "direct"
        full = native_batch(
            [("direct", request(FAMILIES[fallback_family], question, docs, 320))],
            journal,
            {e["key"] for e in charged},
        )["direct"]
        charged.append(full)
        answer = full["answer"]
    if set(journal.done) != {e["key"] for e in charged}:
        raise ValueError("unrelated receipts in this single-question journal")
    return {"route": route, "answer": answer, "usage": cost(charged)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "seal", "replay"))
    parser.add_argument("input", type=Path, help="JSON with question and sources")
    parser.add_argument("journal", type=Path)
    parser.add_argument(
        "--readers",
        nargs=2,
        choices=FAMILIES,
        default=("qwen", "qwen"),
        metavar=("FIRST", "SECOND"),
    )
    parser.add_argument("--expect-sha256")
    args = parser.parse_args()
    item = load_input(args.input)
    families = (
        set(args.readers)
        if len(item[1]) > 1
        else {"llama" if args.readers == ["llama", "llama"] else "qwen"}
    )
    result = checked_run(
        item,
        args.journal,
        args.mode,
        args.expect_sha256,
        evaluate=partial(solve, readers=args.readers),
        models={FAMILIES[f] for f in families},
    )
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
