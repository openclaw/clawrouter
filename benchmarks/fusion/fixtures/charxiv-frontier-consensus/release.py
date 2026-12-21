"""Load the pinned, pre-generated chart answers and scores without model calls."""
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

QUESTIONS = "https://raw.githubusercontent.com/princeton-nlp/CharXiv/7ebe88f78dee387691551f071abcb2b9e1a8025b/data/"
OUTPUTS = "https://huggingface.co/datasets/princeton-nlp/CharXiv/raw/f441eb632fc62f6f777830a0f47619e6e86459b0/existing_evaluations/"
FILES = json.loads(Path(__file__).with_name("sources.json").read_text())


def load(cache, name, fetch=False):
    size, digest = FILES[name]
    path = cache / name
    missing = not path.exists()
    if missing and fetch:
        base = OUTPUTS if name.startswith(("gen-", "scores-")) else QUESTIONS
        with urlopen(base + name, timeout=30) as response:
            raw = response.read(size + 1)
    else:
        raw = path.read_bytes()
    if len(raw) != size or hashlib.sha1(f"blob {size}\0".encode() + raw).hexdigest() != digest:
        raise ValueError(f"{name} differs from its pinned release")
    if missing:
        cache.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=cache, delete=False) as output:
            tmp = Path(output.name)
        try:
            tmp.write_bytes(raw)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    return json.loads(raw)
