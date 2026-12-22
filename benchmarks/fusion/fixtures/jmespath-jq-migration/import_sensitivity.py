"""Regrade a one-line packaging correction to the recovered Llama compiler."""

import json
import sys
from pathlib import Path

from compiler_grade import evaluate
from grade import HERE


def sensitivity(cache):
    artifact = json.loads((HERE / "compiler-library.json").read_bytes())["recovered"]
    raw = json.loads((HERE / "compiler-grades.json").read_bytes())["rows"]
    corrected = evaluate(cache, {"withJson": "import json\n" + artifact["source"]}, {})
    panels = {}
    for old, new in zip(raw, corrected, strict=True):
        if (old["id"], old["panel"]) != (new["id"], new["panel"]):
            raise ValueError("task differs")
        panel = panels.setdefault(old["panel"], {})
        for label, score in [
            ("original", old["scores"]["recovered"]),
            ("withJson", new["scores"]["withJson"]),
        ]:
            c = panel.setdefault(label, {"emitted": 0, "public": 0, "full": 0})
            c["emitted"] += score["available"]
            c["public"] += all(score["public"])
            c["full"] += all(score["public"] + score["held"])
    return {"request": artifact["request"], "panels": panels}


if __name__ == "__main__":
    print(json.dumps(sensitivity(Path(sys.argv[1])), sort_keys=True, indent=2))
