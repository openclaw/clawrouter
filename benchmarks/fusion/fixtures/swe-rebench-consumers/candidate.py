"""Exercise a supplied candidate source tree inside the caller's isolation boundary."""

import argparse
import json
import sys
from pathlib import Path


def sort_imports(programs, source, profile=None):
    import isort

    require_source(isort, source)
    options = {"profile": profile} if profile else {}
    output = {}
    for name, program in programs.items():
        formatted = isort.code(program, **options)
        output[name] = {
            "text": formatted,
            "idempotent": isort.code(formatted, **options) == formatted,
        }
    return output


class Posted(dict):
    def getlist(self, key):
        return [self[key]] if key in self else []


def forms(mode, posted, source):
    import wtforms
    from wtforms import Form, SubmitField
    from wtforms.fields import simple

    require_source(wtforms, source)

    class Existing(Form):
        send = SubmitField("Send")

    legacy = (
        Existing(Posted({"send": "go"})).send.data is True
        and Existing(Posted()).send.data is False
    )
    button = getattr(simple, "ButtonField", None)
    if button is None:
        return {"legacy": legacy, "available": False}

    class Actions(Form):
        save = button("Save", default="publish")
        delete = button(
            "Discard", render_kw={"value": "discard", "formaction": "/discard"}
        )
        inspect = button("Save & keep", render_kw={"value": 'check&"hold"'})

    if mode == "render":
        form = Actions()
        return {
            "legacy": legacy,
            "available": True,
            "html": {name: str(field()) for name, field in form._fields.items()},
        }
    stored = {}
    for name, items in posted.items():
        form = Actions(Posted(items))
        stored[name] = getattr(form, name).data
    return {"available": True, "legacy": legacy, "stored": stored}


def require_source(package, source):
    if not Path(package.__file__).resolve().is_relative_to(source):
        raise ValueError("package was imported from outside the candidate checkout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("mode", choices=["format", "render", "consume"])
    parser.add_argument("--isort-profile")
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    sys.path.insert(0, str(source if args.mode == "format" else source / "src"))
    payload = json.load(sys.stdin)
    result = (
        sort_imports(payload, source, args.isort_profile)
        if args.mode == "format"
        else forms(args.mode, payload, source)
    )
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
