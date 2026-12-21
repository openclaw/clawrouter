"""Find passages for a sourced list, optionally asking a local model about unresolved names."""

import argparse
import json
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from qampari import FAMILIES, cost, norm
from retrieval_coverage import PassageIndex, parse_rewrite, rewrite_request
from solve_source_list import load_input
from synthesize import checked_run, key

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
    candidates: dict[tuple[str, int], set[str]]
    lexical: str | None


def word_spans(text):
    start = None
    for i, char in enumerate(text):
        if char.isalnum() or char == "_" or unicodedata.category(char).startswith("M"):
            if start is None:
                start = i
        elif start is not None:
            yield start, i
            start = None
    if start is not None:
        yield start, len(text)


def name_contexts(question, index, *, caseless=False):
    words = list(word_spans(question))
    for i, (start, end) in enumerate(words):
        raw = unicodedata.normalize("NFKC", question[start:end])
        word = norm(raw)
        if (
            not raw.isalpha()
            or (not caseless and not raw[0].isupper())
            or len(word) < 4
            or word in QUESTION_WORDS
        ):
            continue
        contexts = []
        for j in (i - 1, i + 1):
            if not 0 <= j < len(words):
                continue
            left, right = words[j]
            neighbour = unicodedata.normalize("NFKC", question[left:right])
            anchor = norm(neighbour)
            gap = question[min(right, end) : max(left, start)]
            if (
                gap.isspace()
                and neighbour.isalpha()
                and (
                    (neighbour[0].isupper() and raw[0].isupper())
                    or (
                        caseless
                        and 100 * len(index.postings.get(anchor, ()))
                        <= len(index.texts)
                    )
                )
                and len(anchor) >= 3
                and anchor not in QUESTION_WORDS
                and anchor in index.postings
            ):
                contexts.append((anchor, i - j))
        if contexts:
            yield (start, end), word, contexts


def adjacent_vocabulary(index, contexts):
    candidates = {}
    for anchor, offset in contexts:
        nearby = set()
        for idx, _ in index.postings[anchor]:
            nearby.update(neighbours(norm(index.texts[idx]).split(), anchor, offset))
        candidates[anchor, offset] = {word for word in nearby if word.isalpha()}
    return candidates


def missing_names(question, index, *, caseless=False):
    missing = []
    for (start, end), word, contexts in name_contexts(
        question, index, caseless=caseless
    ):
        if word in index.postings:
            continue
        candidates = adjacent_vocabulary(index, contexts)
        close = {
            s for nearby in candidates.values() for s in nearby if one_edit(word, s)
        }
        missing.append(
            MissingName(
                start,
                end,
                word,
                candidates,
                next(iter(close)) if len(close) == 1 else None,
            )
        )
    return missing


def needs_rewrite(missing, *, confirm=False):
    return any(
        (confirm or m.lexical is None) and any(m.candidates.values()) for m in missing
    )


def repair_query(question, missing, rewrite=None, *, confirm=False):
    rewritten = norm(rewrite or "").split()
    edits = []
    for m in missing:
        value = None if confirm else m.lexical
        if not value and rewritten:
            if (
                confirm
                and m.lexical
                and any(
                    m.token in neighbours(rewritten, a, off) for a, off in m.candidates
                )
            ):
                continue
            accepted = set().union(
                *(
                    neighbours(rewritten, a, off) & choices
                    for (a, off), choices in m.candidates.items()
                )
            )
            if len(accepted) == 1:
                proposed = accepted.pop()
                if not m.lexical or m.lexical == proposed:
                    value = proposed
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


def search(
    question,
    sources,
    *,
    rewriter=None,
    journal=None,
    replay=False,
    caseless=False,
    confirm=False,
):
    if confirm and (not rewriter or journal is None):
        raise ValueError("confirmation requires a rewriter and journal")
    first_id = {}
    for sid, text in sources.items():
        first_id.setdefault(text, sid)
    index = PassageIndex(first_id)
    missing = missing_names(question, index, caseless=caseless)
    rewrite = None
    usage = cost([])
    digest = None
    if rewriter and needs_rewrite(missing, confirm=confirm):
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
    query = repair_query(question, missing, rewrite, confirm=confirm)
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
    parser.add_argument(
        "--caseless",
        action="store_true",
        help="also consider lowercase names next to rare corpus terms",
    )
    parser.add_argument(
        "--confirm-repairs",
        action="store_true",
        help="require model agreement before accepting a unique corpus spelling",
    )
    args = parser.parse_args()
    if args.confirm_repairs and not args.rewriter:
        parser.error("--confirm-repairs requires --rewriter and --journal")
    if bool(args.rewriter) != bool(args.journal) or (args.replay and not args.journal):
        parser.error("use --rewriter and --journal together; --replay requires both")
    print(
        json.dumps(
            search(
                *load_input(args.input),
                rewriter=args.rewriter,
                journal=args.journal,
                replay=args.replay,
                caseless=args.caseless,
                confirm=args.confirm_repairs,
            ),
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
