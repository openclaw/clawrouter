import json


def same_value(a, b):
    return json.dumps(a, sort_keys=True, ensure_ascii=False) == json.dumps(
        b, sort_keys=True, ensure_ascii=False
    )


def grade(case, row):
    value, kind = case["value"], case["storage"]
    text = row["text"]
    visible = text.removeprefix("Value")
    if kind == "json":
        displayed = bool(
            row["jsonValues"] and same_value(row["jsonValues"][-1], value) and visible
        )
        try:
            displayed |= same_value(json.loads(visible), value)
        except (ValueError, TypeError):
            pass
        if type(value) is str:
            displayed |= visible == value and row["valueField"]
        if type(value) is bool:
            displayed |= row["checkbox"] is value
        return {"display": bool(displayed), "edit_behavior": not row["lock"]}
    if kind == "unavailable":
        return {
            "display": "Data unavailable for fixture" in text,
            "edit_behavior": not row["lock"],
        }
    if kind == "nan":
        return {"display": visible == "NaN", "edit_behavior": row["lock"]}
    if isinstance(value, (dict, list)):
        return {"display": "fixture-table" in text, "edit_behavior": not row["lock"]}
    return {
        "display": row["checkbox"] is value
        if type(value) is bool
        else visible == str(value),
        "edit_behavior": row["lock"],
    }
