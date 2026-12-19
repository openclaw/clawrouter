"""Validate actual caller payloads against the schema separately from the generated code."""
import json

from jsonschema import Draft4Validator, Draft202012Validator

from cases import examples, matched_types, wrong_primitive


def audit(examples_to_run, matched):
    groups = {"unambiguous": [], "overlapping": []}
    for case, schema, tags in examples_to_run:
        dialect = Draft202012Validator if schema["openapi"].startswith("3.1") else Draft4Validator
        validators = {
            name: dialect({"components": schema["components"], "$ref": "#/components/schemas/" + name})
            for name in ("Base", "Foo", "Bar")
        }
        overlaps = []
        for tag, expected, other, fields in zip(tags, ("Foo", "Bar"), ("Bar", "Foo"),
                                               ({"foo_count": 3}, {"bar_text": "v"}), strict=True):
            payload = {"kind": tag, **(fields if matched else {})}
            wrong = {**payload, "kind": wrong_primitive(tag)}
            both = validators[other].is_valid(payload)
            if (not validators[expected].is_valid(payload) or
                    validators["Base"].is_valid(payload) == both or validators["Base"].is_valid(wrong)):
                raise ValueError(f"unexpected branch or primitive validation for {case}")
            overlaps.append(both)
        if len(set(overlaps)) != 1:
            raise ValueError(f"asymmetric branch overlap for {case}")
        groups["overlapping" if overlaps[0] else "unambiguous"].append(case)
    return groups


if __name__ == "__main__":
    print(json.dumps({"caller": audit(examples(), False), "matched": audit(matched_types(), True)}, indent=2))
