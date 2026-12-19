import ast
import io
import json
from pathlib import Path
import sys
import tokenize

IGNORE = "# type: ignore[attr-defined]"
NOTE = "# keep package note"


def block(module, spec, top, bottom, comma=False):
    return f"from {module} import (  {top}\n    {spec}{',' if comma else ''}  {bottom}\n)\n"


def cases():
    return {
        "shown": (block("widget_api", "absent as nice", NOTE, IGNORE), ["single"], [NOTE, IGNORE], []),
        "reversed": (block("paint", "shade as color", IGNORE, "# preserve UI note"),
                     ["single"], [IGNORE, "# preserve UI note"], []),
        "no_alias": (block("wheel", "absent", "# keep regional note", IGNORE),
                     ["single"], ["# keep regional note", IGNORE], []),
        "wrapped": (block("very_long_annotated_module_with_several_parts", "nonexistent_field as expected_attribute",
                          IGNORE, "# retain field note", True),
                    ["multi"], [IGNORE, "# retain field note"], []),
        "one_line": ("from leaf import missing as keep  " + IGNORE + "  # maintained by team\n",
                     ["single"], [IGNORE, "# maintained by team"], []),
        "scoped": (block("aaa", "missing as m", "# association one", IGNORE)
                   + "from zzz import should_still_fail\n",
                   ["single", "single"], ["# association one", IGNORE], ["should_still_fail"]),
        "valid_control": ("from melody import tone as sound  # public entry\n",
                          ["single"], ["# public entry"], []),
    }


def imports(text):
    statements = ast.parse(text).body
    if not all(isinstance(node, ast.ImportFrom) and node.level == 0 for node in statements):
        raise ValueError("unexpected Python statement")
    return {node.module: [(alias.name, alias.asname) for alias in node.names] for node in statements}


def observe(case, output):
    before, shape, notes, _ = cases()[case]
    preserved = imports(before) == imports(output)
    if not preserved:
        raise ValueError("unexpected AST import")
    nodes = ast.parse(output).body
    comments = [token.string for token in tokenize.generate_tokens(io.StringIO(output).readline)
                if token.type == tokenize.COMMENT]
    return {
        "same_imports": preserved,
        "shape": ["single" if n.lineno == n.end_lineno else "multi" for n in nodes] == shape,
        "notes": all(sum(c.count(note) for c in comments) == 1 for note in notes),
    }


def main():
    source = Path(sys.argv[1])
    sys.path.insert(0, str(source))
    import isort
    assert Path(isort.__file__).resolve().parent == source / "isort"
    result = {}
    for case, (text, _, _, _) in cases().items():
        output = isort.code(text, profile="black", line_length=100)
        try:
            checks = observe(case, output)
        except (SyntaxError, ValueError, tokenize.TokenError):
            checks = {"same_imports": False, "shape": False, "notes": False}
        checks["stable"] = isort.code(output, profile="black", line_length=100) == output
        result[case] = {"output": output, "checks": checks}
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
