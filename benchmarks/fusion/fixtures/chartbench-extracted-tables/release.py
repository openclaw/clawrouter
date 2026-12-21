"""Read the pinned ChartBench mini benchmark and four model outputs."""
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

REVISION = "548980b09984412b00971968169b7ff148947f09"
FILES = {
    "questions": ("test_mini.jsonl", 383804, "db2c0fb48384a3da091f4a34aed57c14c6a10a73"),
    "llava": ("Result/raw/llava16.jsonl", 505551, "9fdaab7b58accfa64076caa27bc392f35a406cd9"),
    "deplot": ("Result/raw/deplot.jsonl", 1282280, "d1bb6504989edde403ed76095caf7fdfd9819131"),
    "gpt": ("Result/raw/gpt4o.jsonl", 669548, "759d76bfc0c010b995ce924dccfa3c5a27b7b64d"),
    "qwen": ("Result/raw/Qwen2.5-VL-72B-Instruct.jsonl", 604707, "de998dfeb5b3a2c60e9ada6172bc8e1724d5a968"),
}


def read(cache, name, fetch=False):
    filename, size, expected = FILES[name]
    path = cache / filename
    missing = not path.exists()
    if missing and fetch:
        url = f"https://raw.githubusercontent.com/DataArcTech/ChartBench/{REVISION}/{filename}"
        with urlopen(url, timeout=30) as response:
            raw = response.read(size + 1)
    else:
        raw = path.read_bytes()
    if len(raw) != size or hashlib.sha1(f"blob {size}\0".encode() + raw).hexdigest() != expected:
        raise ValueError(f"{filename} differs from the pinned release")
    if missing:
        path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=path.parent, delete=False) as out:
            tmp = Path(out.name)
        try:
            tmp.write_bytes(raw)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    return [json.loads(line) for line in raw.splitlines()]
