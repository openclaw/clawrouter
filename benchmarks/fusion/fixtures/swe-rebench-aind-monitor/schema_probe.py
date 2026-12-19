"""Replay sibling measurement fields from the parent Monitor JSON schema."""
import itertools
import json
from pathlib import Path
import sys


def matching_fields(schema, target):
    properties = schema["properties"]

    def shape(name):
        return {key: value for key, value in properties[name].items()
                if key not in {"title", "description"}}

    return sorted(name for name in properties if name + "_unit" in properties
                  and shape(name) == shape(target)
                  and shape(name + "_unit") == shape(target + "_unit"))


def monitor_context(checkout):
    sys.path.insert(0, str(checkout / "src"))
    from aind_data_schema.components import devices

    if Path(devices.__file__).resolve() != checkout / "src/aind_data_schema/components/devices.py":
        raise RuntimeError("unexpected source package")
    model = devices.Monitor
    payload = dict(name="Panel", manufacturer=devices.Organization.ASUS,
                   relative_position=["Anterior"], refresh_rate=60,
                   width=1024, height=768, viewing_distance=15)
    return model, payload


def outcome(model, record, field):
    from pydantic import ValidationError

    try:
        instance = model.model_validate(record)
        out = json.loads(instance.model_dump_json())
        return {"value": out[field], "unit": out[field + "_unit"],
                "roundtrip": model.model_validate_json(instance.model_dump_json()) == instance}
    except ValidationError:
        return {"rejected": True}


def inspect(checkout, members=None):
    model, payload = monitor_context(checkout)
    members = members or matching_fields(model.model_json_schema(), "brightness")
    values = {"absent": {}, "null": {"value": None}, "zero": {"value": 0},
              "interior": {"value": 37}, "maximum": {"value": 100},
              "outside": {"value": 101}}
    units = {"absent": {}, "null": {"unit": None}, "percent": {"unit": "percent"},
             "explicit_other": {"unit": "fraction of cycle"}, "invalid": {"unit": "meters"}}
    cases = {}
    for field, (value_id, value), (unit_id, unit) in itertools.product(members, values.items(), units.items()):
        record = dict(payload)
        if "value" in value:
            record[field] = value["value"]
        if "unit" in unit:
            record[field + "_unit"] = unit["unit"]
        cases["/".join((field, value_id, unit_id))] = outcome(model, record, field)
    return {"members": members, "cases": cases}


if __name__ == "__main__":
    members = json.loads(sys.argv[2]) if len(sys.argv) > 2 else None
    print(json.dumps(inspect(Path(sys.argv[1]).resolve(), members), sort_keys=True))
