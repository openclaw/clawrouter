"""Run the checkout's Docstub transformer in a fresh interpreter."""

import json
import sys
from pathlib import Path


def observations(repo, expressions):
    sys.path.insert(0, str(repo / "src"))
    import docstub._docstrings as docstrings
    from docstub._analysis import PyImport, TypeMatcher

    if not Path(docstrings.__file__).resolve().is_relative_to(repo / "src"):
        raise RuntimeError("loaded another Docstub installation")
    names = ("WSGIEnvironment", "StartResponse")
    matcher = TypeMatcher(
        types={name: PyImport(from_="wsgiref.types", import_=name) for name in names}
    )
    results = {}
    for expression in expressions:
        try:
            annotation, _ = docstrings.DoctypeTransformer(
                matcher=matcher
            ).doctype_to_annotation(expression)
            results[expression] = {
                "value": annotation.value,
                "imports": sorted(
                    item.format_import()
                    for item in annotation.imports
                    if item.has_import
                ),
            }
        except docstrings.lark.exceptions.UnexpectedInput:
            results[expression] = {"rejected": True}
    return results


if __name__ == "__main__":
    repo = Path(sys.argv[1]).resolve()
    # Docstub can print its own diagnostics. The result file holds only structured observations.
    expressions = json.loads(Path(sys.argv[2]).read_bytes())
    Path(sys.argv[3]).write_text(json.dumps(observations(repo, expressions)))
