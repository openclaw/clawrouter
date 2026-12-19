"""Run fixed inputs against the named source tree, returning the public block API."""
import argparse
import json
import logging
from pathlib import Path
import sys


TAIL = "@book{tail,title={OK}}"
WRAPS = {
    "braced": "@article{main,title={VALUE}}",
    "quoted": '@article{main,title="VALUE"}',
    "comment": "@comment{VALUE}",
    "string": '@string{name="VALUE"}',
}
TOKENS = {"bare": "@", "spaced": "@ {CLEF}", "record": "@article{X}"}


def examples():
    cases = {}
    for wrapper, template in WRAPS.items():
        for layout, prefix in (("inline", "LeQua "), ("continuation", "LeQua\n  ")):
            for token, symbol in TOKENS.items():
                value = prefix + symbol + " 2022"
                doc = template.replace("VALUE", value) + "\n" + TAIL
                if wrapper in ("braced", "quoted"):
                    field = "{" + value + "}" if wrapper == "braced" else '"' + value + '"'
                    head = ["Entry", "article", "main", [["title", field]]]
                elif wrapper == "comment":
                    head = ["ExplicitComment", value]
                else:
                    head = ["String", "name", '"' + value + '"']
                cases[f"{wrapper}.{layout}.{token}"] = (doc, [head, tail_block()])
    for name, head in (("field", "@article{bad,title={unclosed"), ("comment", "@comment{unclosed")):
        for layout, indent in (("column0", ""), ("indented", "  ")):
            cases[f"recover.{name}.{layout}"] = (head + "\n" + indent + TAIL, [["ParsingFailedBlock"], tail_block()])
    cases["preserve.adjacent"] = ("@article{main,title={Hi}} " + TAIL,
                                 [["Entry", "article", "main", [["title", "{Hi}"]]], tail_block()])
    cases["preserve.ordinary"] = (TAIL, [tail_block()])
    return cases


def tail_block():
    return ["Entry", "book", "tail", [["title", "{OK}"]]]


def signature(block):
    kind = type(block).__name__
    if kind == "Entry":
        return [kind, block.entry_type, block.key, [[f.key, f.value] for f in block.fields]]
    if kind == "String":
        return [kind, block.key, block.value]
    if kind in ("ExplicitComment", "ImplicitComment"):
        return [kind, block.comment]
    return [kind]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", type=Path)
    parser.add_argument("--gate", action="store_true")
    args = parser.parse_args()
    sys.path.insert(0, str(args.repo.resolve()))
    import bibtexparser
    assert Path(bibtexparser.__file__).resolve().parent == args.repo.resolve() / "bibtexparser"
    logging.disable(logging.CRITICAL)
    result = {}
    for key, (document, expected) in examples().items():
        if args.gate and key not in {"braced.inline.spaced", "preserve.ordinary"}:
            continue
        blocks = bibtexparser.parse_string(document, parse_stack=[]).blocks
        actual = [signature(block) for block in blocks]
        result[key] = {"pass": actual == expected, "blocks": actual}
    print(json.dumps(result, sort_keys=True))
