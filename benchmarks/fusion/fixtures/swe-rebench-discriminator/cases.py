"""Public caller variants for a generated two-branch Pydantic discriminator."""

from copy import deepcopy
import json
from pathlib import Path

SCHEMA = Path(__file__).with_name("schema.json")
CASES = [
    ("original", "inline", "integer", 1, "integer", 2),
    ("keep-string", "inline", "string", "01", "string", "2"),
    ("type-ref", "ref", "integer", 1, "integer", 2),
    ("no-enum", "plain", "integer", -2, "integer", 10),
    ("mixed", "inline", "integer", -2, "string", "02"),
    ("inherited", "inherited", "integer", -3, "integer", 17),
    ("hold-ref", "ref", "integer", -11, "string", "003"),
    ("hold-inherited", "inherited", "string", "03", "integer", 19),
    ("ref-no-enum", "ref-plain", "integer", 1, "integer", 2),
    ("property-allOf", "composed-ref", "integer", 1, "integer", 2),
    ("property-allOf-no-enum", "composed-ref-plain", "integer", 1, "integer", 2),
    ("integer-in-allOf-subschema", "composed-inline", "integer", -3, "integer", 8),
    ("const", "const", "integer", 1, "integer", 2),
    ("boolean", "inline", "boolean", True, "boolean", False),
    ("fraction", "inline", "number", 1.5, "number", 2.25),
    ("hold-ref-no-enum", "ref-plain", "integer", -13, "integer", 21),
    ("hold-property-allOf", "composed-ref", "integer", 12, "integer", -42),
    ("hold-property-allOf-no-enum", "composed-ref-plain", "integer", -7, "integer", 37),
    ("hold-composed-inline", "composed-inline", "integer", 31, "integer", -14),
    ("hold-const", "const", "integer", -2, "integer", 11),
]
HELD = frozenset(case for case, *_ in CASES if case.startswith("hold-"))
EXPLORATORY = frozenset(("boolean", "fraction"))
WITNESS = "ref-no-enum"


def examples():
    original = json.loads(SCHEMA.read_bytes())
    for name, style, left_type, left, right_type, right in CASES:
        schema = deepcopy(original)
        models = schema["components"]["schemas"]
        base = models["Base"]
        mapping = {}
        for branch, kind, tag in [("Foo", left_type, left), ("Bar", right_type, right)]:
            key = str(tag).lower() if kind == "boolean" else str(tag)
            mapping[key] = "#/components/schemas/" + branch
            field = {"type": kind}
            if "plain" not in style:
                field["enum"] = [tag]
            if style in ("ref", "ref-plain", "composed-ref", "composed-ref-plain"):
                models[branch + "Tag"] = field
                field = {"$ref": "#/components/schemas/" + branch + "Tag"}
            if style.startswith("composed-"):
                field = {"allOf": [field]}
            if style == "const":
                schema["openapi"] = "3.1.0"
                field = {"type": kind, "const": tag}
            models[branch]["properties"]["kind"] = field
            if style == "inherited":
                models[branch + "Fields"] = models[branch]
                models[branch] = {"allOf": [
                    {"$ref": "#/components/schemas/" + branch + "Fields"},
                    {"type": "object", "properties": {"label": {"type": "string"}}},
                ]}
        base["discriminator"]["mapping"] = mapping
        if name in HELD and name not in ("hold-ref", "hold-inherited"):
            base["oneOf"].reverse()
        yield name, schema, (left, right)


def wrong_primitive(tag):
    if type(tag) is bool:
        return str(tag).lower()
    return int(tag) if isinstance(tag, str) else str(tag)


def matched_types():
    original = json.loads(SCHEMA.read_bytes())
    for style in ("inline-allOf", "ref-no-enum", "allOf-ref-no-enum", "inline-enum"):
        for kind, tags in [("integer", (-3, 8)), ("string", ("-3", "8"))]:
            schema = deepcopy(original)
            models = schema["components"]["schemas"]
            mapping = {}
            for branch, tag, extra, extra_type in [
                ("Foo", tags[0], "foo_count", "integer"), ("Bar", tags[1], "bar_text", "string")
            ]:
                mapping[str(tag)] = "#/components/schemas/" + branch
                field = {"type": kind}
                if style in ("inline-allOf", "inline-enum"):
                    field["enum"] = [tag]
                else:
                    models[branch + "Tag"] = field
                    field = {"$ref": "#/components/schemas/" + branch + "Tag"}
                if style in ("inline-allOf", "allOf-ref-no-enum"):
                    field = {"allOf": [field]}
                models[branch]["properties"] = {"kind": field, extra: {"type": extra_type}}
                models[branch]["required"] = ["kind", extra]
            models["Base"]["discriminator"]["mapping"] = mapping
            yield f"{style}/{kind}", schema, tags
