"""Read aligned numeric predictions from the pinned MEGA-Bench release."""
import argparse
import json
from pathlib import Path

from inputs import aligned_queries, images_key
from mega_release import FILES, TASKS, chart_tasks

OPEN_FILES = {
    "qwen": ("Qwen2_VL_72B", 10236065, "3159109107201b3cf152f596198ce0b20ac94992"),
    "internvl": ("InternVL2_Llama3_76B", 10196786, "f5227218529d5e033b80b1a146444d45661f60b4"),
    "llava": ("Llava_Onevision_72B", 9417219, "8f5f1572cc76c04426b0d00189e0e286213705a5"),
}
PANELS = [["gpt", "gemini", "claude"], ["qwen", "internvl", "llava"]]
NUMERIC_TASKS = [name for name, (_, intent) in TASKS.items() if intent in {"estimate", "forecast"}]


def inputs(cache, fetch):
    roster = {**FILES, **OPEN_FILES}
    releases = {model: chart_tasks(cache, model, fetch, files=roster) for model in roster}
    rows = []
    for name, index, row, aligned in aligned_queries(releases, NUMERIC_TASKS):
        rows.append(dict(task=name, index=index, target=float(row["correct_answer"]["Answer"]),
                         images=[images_key(path) for path in row["images"]],
                         answers={m: r["response"] for m, r in aligned.items()},
                         native={m: r["scores"]["query"] for m, r in aligned.items()}))
    return {"panels": PANELS, "models": {m: f[0] for m, f in roster.items()}, "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mega_cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(inputs(args.mega_cache, args.fetch)))
