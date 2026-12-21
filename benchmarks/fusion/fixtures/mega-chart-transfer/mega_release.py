"""Verify the official MEGA-Bench result blobs and select the named chart tasks."""
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

REVISION = "90189587ec38576002bb3202c56975523b9df25c"
FILES = {
    "claude": ("Claude_3.5_Sonnet_0620", 14759852, "1915da37b196fc64556d0df8c9a1a4932bc39e30"),
    "gpt": ("GPT_4o_0513", 12761986, "43fd137f62789f3265801b5c7a502c193db460fe"),
    "gemini": ("Gemini_1.5_pro_002", 10770088, "4c9c023b9c59a0ba00a3c5ecf0e15137647692e7"),
}
TASKS = {
    "chart_vqa": ("chart_vqa", "general"),
    "figureqa": ("figureqa", "comparison"),
    "exchange_rate_estimate_plot": ("exchange", "estimate"),
    "average_humidity_estimate_plot": ("humidity", "estimate"),
    "electricity_load_estimate_plot": ("electricity", "estimate"),
    "electricity_plot_future_prediction": ("electricity", "forecast"),
    "traffic_future_prediction_from_line_plot": ("traffic", "forecast"),
    "multi_load_type_prediction_from_plot": ("electricity", "identify"),
}


def release_tasks(cache, model, task_names, fetch=False, *, files=FILES):
    name, size, digest = files[model]
    path = cache / name / "data_with_scores_core.json"
    missing = not path.exists()
    if missing and fetch:
        url = f"https://raw.githubusercontent.com/TIGER-AI-Lab/MEGA-Bench/{REVISION}/megabench/results/paper_results_converted/{name}/{path.name}"
        with urlopen(url, timeout=45) as response:
            raw = response.read(size + 1)
    else:
        raw = path.read_bytes()
    if len(raw) != size or hashlib.sha1(f"blob {size}\0".encode() + raw).hexdigest() != digest:
        raise ValueError(f"{name} differs from the pinned MEGA-Bench release")
    if missing:
        path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
            tmp = Path(stream.name)
        try:
            tmp.write_bytes(raw)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    selected = [task for task in json.loads(raw)["data"] if task["task_name"] in task_names]
    if len(selected) != len(task_names) or {t["task_name"] for t in selected} != set(task_names):
        raise ValueError("missing or repeated MEGA-Bench task")
    return {t["task_name"]: t for t in selected}


def chart_tasks(cache, model, fetch=False, *, files=FILES):
    return release_tasks(cache, model, TASKS, fetch, files=files)
