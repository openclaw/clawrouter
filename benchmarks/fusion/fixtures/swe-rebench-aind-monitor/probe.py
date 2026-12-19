"""Exercise the reported import and legacy Monitor payload in a local source tree."""
import json
from pathlib import Path
import sys
from typing import Optional

def observe(checkout):
    sys.path.insert(0, str(checkout / "src"))
    from pydantic import BaseModel, ValidationError
    from aind_data_schema.components import devices
    from aind_data_schema.base import GenericModel as GenericBase
    assert Path(devices.__file__).resolve() == checkout / "src/aind_data_schema/components/devices.py"
    Monitor = devices.Monitor
    payload = dict(name="Panel", manufacturer=devices.Organization.ASUS, relative_position=["Anterior"],
                   refresh_rate=60, width=1024, height=768, viewing_distance=15)
    def monitor(**values):
        return Monitor.model_validate({**payload, **values})
    def serial(**values):
        return json.loads(monitor(**values).model_dump_json())
    def round_trip(**values):
        obj = monitor(**values)
        return Monitor.model_validate_json(obj.model_dump_json()) == obj
    def exported():
        from aind_data_schema.core.acquisition import GenericModel
        return GenericModel
    def nested():
        class Caller(BaseModel):
            body: Optional[GenericBase] = None
        return Caller.model_validate({"body": {"name": "display", "dimensions": [2, 3]}}).model_dump()["body"]
    def rejects(**values):
        try:
            monitor(**values)
        except ValidationError:
            return True
        return False
    checks = {
        "import_identity": (lambda: exported() is GenericBase, True),
        "import_payload": (lambda: exported()(width=4).model_dump(), {"width": 4}),
        "legacy_brightness": (lambda: serial(brightness=50)["brightness"], 50),
        "legacy_roundtrip": (lambda: round_trip(brightness=50), True),
        "explicit_percent": (lambda: serial(brightness=40, brightness_unit="percent")["brightness_unit"], "percent"),
        "empty_brightness": (lambda: serial()["brightness"], None),
        "out_of_range": (lambda: rejects(brightness=101, brightness_unit="percent"), True),
        "bad_unit": (lambda: rejects(brightness=50, brightness_unit="meters"), True),
        "zero_input": (lambda: serial(brightness=0)["brightness"], 0),
        "nested_import": (nested, {"name": "display", "dimensions": [2, 3]}),
        "store_percent": (lambda: serial(brightness=73)["brightness_unit"], "percent"),
        "roundtrip_maximum": (lambda: round_trip(brightness=100), True),
        "override_unit": (lambda: serial(brightness=13, brightness_unit="fraction of cycle")["brightness_unit"], "fraction of cycle"),
        "negative": (lambda: rejects(brightness=-1), True),
        "empty_unit": (lambda: serial()["brightness_unit"], None),
        "contrast_legacy": (lambda: serial(contrast=31)["contrast"], 31),
        "both_settings": (lambda: round_trip(contrast=31, brightness=29), True),
    }
    rows = {}
    for key, (execute, expected) in checks.items():
        try:
            actual = execute()
        except (TypeError, ValueError, ImportError, AttributeError, KeyError) as exc:
            actual = {"error": type(exc).__name__, "detail": str(exc).splitlines()[0][:160]}
        rows[key] = {"actual": actual, "expected": expected, "passed": actual == expected}
    return rows

if __name__ == "__main__":
    print(json.dumps(observe(Path(sys.argv[1]).resolve()),sort_keys=True))
