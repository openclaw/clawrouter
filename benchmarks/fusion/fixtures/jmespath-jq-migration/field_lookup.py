"""Translate a JMESPath field or field chain into a null-preserving jq lookup."""

import json


def field_path(tree):
    if tree["type"] == "field":
        return [tree["value"]]
    if (
        tree["type"] == "subexpression"
        and tree["children"]
        and all(child["type"] == "field" for child in tree["children"])
    ):
        return [child["value"] for child in tree["children"]]
    return None


def field_filter(tree):
    path = field_path(tree)
    if path is None:
        return None
    return " | ".join(
        f'if type == "object" then .[{json.dumps(key)}] else null end' for key in path
    )
