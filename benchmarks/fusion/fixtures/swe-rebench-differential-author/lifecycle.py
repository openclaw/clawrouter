"""Replay a three-scope feature-flag lifecycle on a trusted local CanvasAPI checkout."""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import parse_qs


def exercise(scope, raw_name):
    import requests_mock
    from canvasapi import Canvas
    from canvasapi.feature import Feature, FeatureFlag

    origin = "https://canvas.example"
    name = "gradebook"
    receiver_path = f"/api/v1/{scope}s/31"
    flag_path = f"{receiver_path}/features/flags/{name}"
    record = {
        "context_type": scope.capitalize(),
        "context_id": 31,
        "feature": name,
        "state": "on",
    }
    with requests_mock.Mocker(real_http=False) as adapter:
        adapter.get(origin + receiver_path, json={"id": 31})
        adapter.get(origin + flag_path, json=record)
        adapter.put(origin + flag_path, json={**record, "state": "off"})
        adapter.delete(origin + flag_path, json=record)
        api = Canvas(origin, "fixture")
        receiver = getattr(api, "get_" + scope)(31)
        feature = Feature(
            receiver._requester,
            {
                scope + "_id": 31,
                "name": name,
                "display_name": "Gradebook",
                "applies_to": scope.capitalize(),
            },
        )
        arg = name if raw_name else feature
        error = None
        returned = []
        try:
            flag = receiver.get_feature_flag(arg)
            returned.append(isinstance(flag, FeatureFlag) and flag.feature == name)
            updated = flag.set_feature_flag(arg, state="off")
            returned.append(isinstance(updated, FeatureFlag) and updated.state == "off")
            deleted = updated.delete(arg)
            returned.append(
                isinstance(deleted, FeatureFlag) and deleted.feature == name
            )
        except (
            AttributeError,
            TypeError,
            ValueError,
            requests_mock.exceptions.NoMockAddress,
        ) as exc:
            error = type(exc).__name__
        history = [
            {"method": req.method, "path": req.path, "form": parse_qs(req.text or "")}
            for req in adapter.request_history
        ]
    expected = [
        {"method": "GET", "path": receiver_path, "form": {}},
        {"method": "GET", "path": flag_path, "form": {}},
        {"method": "PUT", "path": flag_path, "form": {"state": ["off"]}},
        {"method": "DELETE", "path": flag_path, "form": {}},
    ]
    return {
        "passed": returned == [True, True, True]
        and history == expected
        and error is None,
        "history": history,
        "returns": returned,
        "error": error,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    sys.path.insert(0, str(args.source.resolve()))
    print(
        json.dumps(
            {
                scope: {
                    kind: exercise(scope, kind == "string")
                    for kind in ("string", "feature")
                }
                for scope in ("account", "course", "user")
            }
        )
    )


if __name__ == "__main__":
    main()
