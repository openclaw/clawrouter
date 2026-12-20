"""Combine ranked five-letter entries using the 25 visible crossing constraints."""

import itertools
import re
from collections import Counter
from functools import lru_cache

WORD = re.compile(r"[A-Z]{5}")
BLANK = "_____"


def entries(rows):
    """List a grid's five horizontal and five vertical words, in clue order."""
    return [*rows, *("".join(column) for column in zip(*rows))]


def board_ballot(rows):
    return [[word] if WORD.fullmatch(word) else [] for word in entries(rows)]


def word_support(ballots):
    support = [Counter() for _ in range(10)]
    for ballot in ballots:
        if len(ballot) != 10:
            raise ValueError("expected ten entry lists")
        for slot, words in enumerate(ballot):
            if not isinstance(words, list) or len(words) > 3:
                raise ValueError("expected at most three ordered candidates")
            seen = set()
            for rank, word in enumerate(words):
                if word is None:
                    continue
                if not isinstance(word, str) or not WORD.fullmatch(word):
                    raise ValueError("expected a five-letter candidate or null")
                if word not in seen:
                    support[slot][word] += 3 - rank
                    seen.add(word)
    if any(len(slot) > 6 for slot in support):
        raise ValueError("expected at most six distinct words per entry")
    return support


def combine(ballots):
    """Return one grid. Candidate scoring never sees the puzzle's solution."""
    support = word_support(ballots)
    options = [sorted(slot) or [BLANK] for slot in support]

    @lru_cache(maxsize=None)
    def best_down(column, letters):
        best = (-1, -1)
        for word in options[5 + column]:
            matches = sum(a == b and a != "_" for a, b in zip(letters, word))
            score = (matches, support[5 + column][word])
            if score > best:
                best = score
                winner = word
        return winner, best[0], best[1]

    best = (-1, -1)
    for rows in itertools.product(*options[:5]):
        down = [best_down(j, letters) for j, letters in enumerate(zip(*rows))]
        score = (sum(matches for _, matches, _ in down),
                 sum(support[i][word] for i, word in enumerate(rows)) + sum(points for _, _, points in down))
        if score > best:
            best = score
            across, columns = rows, down

    # A disputed cell goes to the entry with more independently agreeing
    # crossings, then to stronger candidate support. Across wins exact ties.
    board = []
    for i, row in enumerate(across):
        matches = sum(c == columns[j][0][i] and c != "_" for j, c in enumerate(row))
        confidence = matches, support[i][row]
        line = []
        for j, c in enumerate(row):
            word, down_matches, points = columns[j]
            other = word[i]
            if other != "_" and (c == "_" or (down_matches, points) > confidence):
                c = other
            line.append(c)
        board.append("".join(line))
    return board


def grade(rows, answer):
    words, expected = entries(rows), entries(answer)
    return {
        "grids": int(rows == answer),
        "words": sum(a == b for a, b in zip(words, expected)),
        "letters": sum(a == b for a, b in zip("".join(rows), "".join(answer))),
    }
