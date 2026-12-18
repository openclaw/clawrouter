"""Record field state and the action a Python controller would dispatch."""

import argparse
import json
import sys
from pathlib import Path

CASES = {
    "normal": [("save", "publish"), ("discard", "discard")],
    "reversed": [("discard", "discard"), ("save", "publish")],
    "escaped": [("save", "draft"), ("discard", 'résumé & "hold"')],
    "empty": [("save", "fallback"), ("discard", "discard")],
}


class Posted(dict):
    def getlist(self, key):
        return [self[key]] if key in self else []


def run(source, phase, posts):
    sys.path.insert(0, str(source / "src"))
    import wtforms
    from wtforms import Form, StringField, SubmitField
    from wtforms.fields.simple import ButtonField

    if not Path(wtforms.__file__).resolve().is_relative_to(source):
        raise ValueError("WTForms did not load from the candidate")
    result = {}
    for case, definitions in CASES.items():
        hits = []

        def callable_default(evaluations=hits):
            evaluations.append("evaluated")
            return "publish"

        fields = {}
        for name, value in definitions:
            default = callable_default if case == "normal" and name == "save" else value
            override = {"value": ""} if case == "empty" and name == "save" else {}
            fields[name] = ButtonField(
                name.title(), default=default, render_kw=override
            )
        actions = type("Actions", (Form,), fields)
        if phase == "render":
            form = actions()
            markup = {name: str(form[name]()) for name in fields}
            result[case] = {
                "html": markup,
                "initial": {name: form[name].data for name in fields},
                "default_calls": len(hits),
            }
        else:
            responses = {}
            for activated, entries in posts[case].items():
                form = actions(Posted(entries))
                state = {name: form[name].data for name in fields}
                chosen = next(
                    (name for name, value in state.items() if value is not None), None
                )
                responses[activated] = {"state": state, "action": chosen}
            result[case] = responses

    class Existing(Form):
        title = StringField(default="keep")
        submit = SubmitField()

    result["legacy"] = (
        Existing().title.data == "keep"
        and Existing(Posted({"title": "changed", "submit": "yes"})).title.data
        == "changed"
        and Existing(Posted({"submit": "yes"})).submit.data is True
        and Existing(Posted()).submit.data is False
    )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("phase", choices=["render", "consume"])
    args = parser.parse_args()
    print(
        json.dumps(
            run(args.source.resolve(strict=True), args.phase, json.load(sys.stdin))
        )
    )
