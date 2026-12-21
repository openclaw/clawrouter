"""Check candidate answer mentions in passages retrieved from the original document."""
import math
import re
import unicodedata
from collections import Counter

STOP = set("""a an and are as at be by can did do does for from how i if in into is it its of on or
that the their there these this those to was what when where which who with would you your according
document given information provided page pages""".split())


def words(text):
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold())


class PassageIndex:
    def __init__(self, pages):
        self.passages, self.counts = [], []
        frequency = Counter()
        for page in pages:
            tokens = words(page)
            for i in range(0, len(tokens), 80):
                chunk = tokens[i:i + 120]
                counts = Counter(chunk)
                self.passages.append(" " + " ".join(chunk) + " ")
                self.counts.append(counts)
                frequency.update(counts.keys())
                if i + 120 >= len(tokens):
                    break
        n = len(self.passages)
        self.idf = {t: math.log1p((n - df + 0.5) / (df + 0.5)) for t, df in frequency.items()}
        lengths = [c.total() for c in self.counts]
        avg = sum(lengths) / n if n else 1
        self.penalty = [1.2 * (0.25 + 0.75 * length / avg) for length in lengths]

    def retrieve(self, question):
        terms = sorted(set(words(question)) - STOP)
        ranked = []
        for i, counts in enumerate(self.counts):
            shared = [t for t in terms if t in counts]
            if len(shared) >= 2:
                value = sum(self.idf[t] * counts[t] * 2.2 / (counts[t] + self.penalty[i]) for t in shared)
                ranked.append((-value, i))
        return [self.passages[i] for _, i in sorted(ranked)[:3]]


def witness(value, question_terms, passages):
    if not isinstance(value, str) or len(value.strip()) > 96 or value.lstrip().startswith("["):
        return False
    scalar = unicodedata.normalize("NFKC", value).strip().casefold()
    if re.fullmatch(r"[+−-]?(?:\d+(?:[.,'\s]\d+)*|[.,]\d+)(?:e[+−-]?\d+)?", scalar):
        return False
    tokens = words(value)
    if not tokens or set(tokens) <= question_terms:
        return False
    quote = " ".join(tokens)
    if quote in {"not answerable", "not applicable", "fail to answer", "failed to extract", "failed",
                 "yes", "no", "true", "false"}:
        return False
    if len(tokens) == 1 and (len(quote) < 5 or quote.isnumeric()):
        return False
    return any(" " + quote + " " in passage for passage in passages)


def read_with_evidence(question, passages, readers):
    """Return the first witnessed answer; retain the first reader if none is witnessed."""
    if len(readers) != 3 or not all(callable(r) for r in readers):
        raise ValueError("provide three ordered document readers")
    terms = set(words(question))
    first = readers[0]()
    if not passages or witness(first, terms, passages):
        return 0, 1
    for i in (1, 2):
        if witness(readers[i](), terms, passages):
            return i, i + 1
    return 0, 3
