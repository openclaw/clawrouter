"""Select one contrast pair per held-out TabFact page before running any models."""
import argparse
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen

from screen_lookup import TOPIC
from table_witness import validate_table

REVISION = "2ab782ba42b5808076ac91fec846473aa5315a79"
ROOT = f"https://raw.githubusercontent.com/wenhuchen/Table-Fact-Checking/{REVISION}/"
CASES_SHA256 = "b7daad47cc7fd2bf5b6bd5f7cbeeaf04e96ef3b5c0a6b7a0cc915855dedd3f21"
SALT = "clawrouter-tabfact-source-selection-v1"


def digest(*parts):
    return hashlib.sha256(json.dumps([SALT, *parts], ensure_ascii=False).encode()).hexdigest()


@contextmanager
def cache_writer(cache):
    import fcntl
    cache.mkdir(parents=True, exist_ok=True)
    with (cache / ".writer.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def source(cache, path):
    root = cache / REVISION
    target = root / path
    if not target.exists():
        with cache_writer(root):
            if not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                with urlopen(ROOT + path, timeout=40) as response:
                    data = response.read()
                temp = target.with_suffix(target.suffix + ".partial")
                temp.write_bytes(data)
                temp.replace(target)
    return target.read_text(encoding="utf-8")

def sample(cache):
    pairs = json.loads(source(cache, "pairwise_data/all_positive_negative_pairs.json"))
    titles = json.loads(source(cache, "data/table_to_page.json"))
    test = set(json.loads(source(cache, "data/test_id.json")))
    candidates = []
    for key, first, second in pairs:
        if key not in test or key not in titles or not re.fullmatch(r"[0-9]+-[0-9]+-[0-9]+\.html\.csv", key):
            continue
        title = titles[key][0]
        if (TOPIC.search(title) and first.strip() and second.strip() and first != second
                and max(len(first), len(second)) <= 240):
            candidates.append((digest(key, *sorted([first, second])), key, title, first, second))
    chosen, pages = [], set()
    for _, key, title, first, second in sorted(candidates):
        if title in pages:
            continue
        table = [row.split("#") for row in source(cache, "data/all_csv/" + key).splitlines()]
        try:
            validate_table(table)
        except ValueError:
            continue
        if not (3 <= len(table) <= 28 and 2 <= len(table[0]) <= 12 and
                len(json.dumps(table, ensure_ascii=False)) <= 3800):
            continue
        pages.add(title)
        for claim in sorted([first, second]):
            chosen.append({"id": digest(key, claim), "source": key, "context": {
                "title": title, "question": claim, "table": table}})
        if len(pages) == 24:
            break
    if len(pages) != 24:
        raise ValueError("incomplete sample")
    return sorted(chosen, key=lambda row: row["id"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    print(json.dumps(sample(args.cache), ensure_ascii=False, separators=(",", ":")))
