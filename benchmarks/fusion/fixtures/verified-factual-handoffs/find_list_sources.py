"""Find passages for a sourced list, optionally asking a local model about unresolved names."""

import argparse
import json
import re
from dataclasses import dataclass
from pathlib import Path

from qampari import FAMILIES, cost, norm
from retrieval_coverage import PassageIndex, parse_rewrite, rewrite_request
from solve_source_list import load_input
from synthesize import checked_run, key

WORDS = re.compile(r"[^\W\d_]+", re.UNICODE)
QUESTION_WORDS = frozenset(
    [
        "what",
        "who",
        "which",
        "where",
        "when",
        "whose",
        "how",
        "did",
        "does",
        "do",
        "is",
        "are",
        "was",
        "were",
        "has",
        "have",
        "can",
        "the",
        "in",
        "on",
        "of",
        "by",
        "for",
        "name",
        "list",
    ]
)


def one_edit(a, b):
    if len(a) > len(b):
        a, b = b, a
    if len(b) - len(a) > 1 or a == b:
        return False
    first = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), len(a))
    if len(a) != len(b):
        return a[first:] == b[first + 1 :]
    if a[first + 1 :] == b[first + 1 :]:
        return True
    return (
        a[first : first + 2] == b[first : first + 2][::-1]
        and a[first + 2 :] == b[first + 2 :]
    )


def neighbours(words, anchor, offset):
    return {
        words[i + offset]
        for i, word in enumerate(words)
        if word == anchor and 0 <= i + offset < len(words)
    }


@dataclass
class MissingName:
    start: int
    end: int
    token: str
    contexts: list
    candidates: set
    lexical: str | None


def name_contexts(question, index):
    words = list(WORDS.finditer(question))
    for i, m in enumerate(words):
        word = norm(m.group())
        if not m.group()[0].isupper() or len(word) < 4 or word in QUESTION_WORDS:
            continue
        contexts = []
        for j in (i - 1, i + 1):
            if not 0 <= j < len(words):
                continue
            n = words[j]
            anchor = norm(n.group())
            gap = question[min(n.end(), m.end()) : max(n.start(), m.start())]
            if (
                gap.isspace()
                and n.group()[0].isupper()
                and len(anchor) >= 3
                and anchor not in QUESTION_WORDS
                and anchor in index.postings
            ):
                contexts.append((anchor, i - j))
        if contexts:
            yield m, word, contexts


def adjacent_vocabulary(index, contexts):
    candidates = set()
    for anchor, offset in contexts:
        for idx, _ in index.postings[anchor]:
            candidates.update(
                neighbours(norm(index.texts[idx]).split(), anchor, offset)
            )
    return candidates


def missing_names(question, index):
    missing = []
    for m, word, contexts in name_contexts(question, index):
        if word in index.postings:
            continue
        candidates = {s for s in adjacent_vocabulary(index, contexts) if s.isalpha()}
        close = [s for s in candidates if one_edit(word, s)]
        missing.append(
            MissingName(
                m.start(),
                m.end(),
                word,
                contexts,
                candidates,
                close[0] if len(close) == 1 else None,
            )
        )
    return missing


def repair_query(question, missing, rewrite=None):
    rewritten = norm(rewrite or "").split()
    edits = []
    for m in missing:
        value = m.lexical
        if not value and rewritten:
            proposals = set().union(
                *(neighbours(rewritten, a, off) for a, off in m.contexts)
            )
            accepted = proposals & m.candidates
            if len(accepted) == 1:
                value = accepted.pop()
        if value:
            edits.append((m.start, m.end, value))
    for start, end, value in reversed(edits):
        question = question[:start] + value + question[end:]
    return question


def resolve_rewrite(question, model, journal):
    req = rewrite_request(model, question)
    if not set(journal.done) <= {key(req)}:
        raise ValueError("journal contains a different query rewrite")
    receipt = journal.ask(req)
    return {"rewrite": parse_rewrite(receipt["answer"]), "usage": cost([receipt])}


def search(question, sources, *, rewriter=None, journal=None, replay=False):
    first_id = {}
    for sid, text in sources.items():
        first_id.setdefault(text, sid)
    index = PassageIndex(first_id)
    missing = missing_names(question, index)
    rewrite = None
    usage = cost([])
    digest = None
    if rewriter and any(m.lexical is None for m in missing):
        model = FAMILIES[rewriter]
        result = checked_run(
            question,
            journal,
            "replay" if replay else "acquire",
            evaluate=lambda q, j: resolve_rewrite(q, model, j),
            models={model},
        )
        rewrite, usage, digest = (
            result["rewrite"],
            result["usage"],
            result["journal_sha256"],
        )
    elif journal is not None and (
        journal.exists() or journal.with_name(journal.name + ".sha256").exists()
    ):
        raise ValueError(
            "this question needs no rewrite; existing journal belongs to a different run"
        )
    query = repair_query(question, missing, rewrite)
    texts = [index.texts[i] for i in index.retrieve(query, 10)]
    return {
        "question": question,
        "sources": {first_id[t]: t for t in texts},
        "search": {"query": query, "usage": usage, "journal_sha256": digest},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "input", type=Path, help="JSON with question and source-ID-to-text mapping"
    )
    parser.add_argument("--rewriter", choices=FAMILIES)
    parser.add_argument("--journal", type=Path)
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    if bool(args.rewriter) != bool(args.journal) or (args.replay and not args.journal):
        parser.error("use --rewriter and --journal together; --replay requires both")
    print(
        json.dumps(
            search(
                *load_input(args.input),
                rewriter=args.rewriter,
                journal=args.journal,
                replay=args.replay,
            ),
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
