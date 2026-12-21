"""One supplementary public contract per historical method, run in the same sandbox."""

from library import execute

PROBES = {
    "textwrap": """
def _contract():
    text = "tea  abcdefghijklmnop"
    rows = wrap(text, 5, expand_tabs=False, drop_whitespace=False, break_long_words=True)
    words = wrap(text, 5, expand_tabs=False, drop_whitespace=True, break_long_words=False)
    clean = wrap(text, 5, expand_tabs=False)
    return (''.join(rows) == text and all(0 < len(row) <= 5 for row in rows)
            and words == ["tea", "abcdefghijklmnop"]
            and bool(clean) and all(row and row == row.rstrip() for row in clean))
""",
    "difflib": """
def _contract():
    other = "abca"
    matcher = SequenceMatcher(None, "aabca", other)
    for idx, text in enumerate(("aabca", "zzabc")):
        if idx:
            matcher.set_seq1(text)
        def fields():
            return [(m.a, m.b, m.size) for m in matcher.get_matching_blocks()]
        cold, warm = fields(), fields()
        if cold != warm or not cold or cold[-1] != (len(text), len(other), 0):
            return False
        for a, b, size in cold[:-1]:
            if not (size > 0 and 0 <= a <= len(text)-size and 0 <= b <= len(other)-size
                    and text[a:a+size] == other[b:b+size]):
                return False
    return True
""",
}


def check(module, task):
    source = None if module is None else module + "\n" + PROBES[task]
    return execute("_contract", source, [[]]) == [{"value": True}]
