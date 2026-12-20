"""Prepare the frozen six-table DataBench panel. PyArrow is needed only for source preparation."""
import argparse
from contextlib import closing
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from urllib.request import urlopen

from claim_review import compact
from query_repair import preview_values
from tabfact_sample import cache_writer

REVISION = "e75d53add267d2f9cfa32efd65ad77f0807adfad"
ROOT = f"https://huggingface.co/datasets/cardiffnlp/databench/resolve/{REVISION}/"
CASES = "24d12ed88080f0d043c4b143ca25689efd9e38de65e05d347b1cd8e490c6ee60"
SPLITS = {"dev": ["007_Fifa", "013_Roller", "035_Billboard"],
          "confirm": ["044_IMDb", "046_120", "051_Pokemon"]}


def check_sources(root, fetch):
    hashes = json.loads(Path(__file__).with_name("databench-sources.json").read_bytes())
    for name, expected in hashes.items():
        path = root / name
        if not path.exists() and fetch:
            path.parent.mkdir(exist_ok=True, parents=True)
            with TemporaryDirectory(dir=path.parent) as temp:
                output = Path(temp) / "download"
                with urlopen(ROOT + name, timeout=90) as response, output.open("wb") as out:
                    while block := response.read(1024 * 1024):
                        out.write(block)
                with output.open("rb") as f:
                    if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                        raise ValueError("source digest mismatch: " + name)
                output.replace(path)
        with path.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError("source digest mismatch: " + name)


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def scalar(value):
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if value is None or isinstance(value, (str, int, float)):
        return value
    return value.isoformat()


def row_digest(rows):
    h = hashlib.sha256()
    for row in rows:
        # SQLite stores integral reals and boolean input as numbers.
        cells = [int(v) if isinstance(v, bool) or (isinstance(v, float) and v.is_integer()) else v for v in row]
        h.update(compact(cells).encode() + b"\n")
    return h.digest()


def make_snapshot(parquet, dest, columns, schema):
    import pyarrow.parquet as pq
    original = pq.ParquetFile(parquet)
    def rows():
        for batch in original.iter_batches(columns=columns, batch_size=4096):
            if batch.schema.names != columns:
                raise ValueError("source projection changed column order")
            for row in zip(*(batch.column(i).to_pylist() for i in range(len(columns))), strict=True):
                yield tuple(scalar(v) for v in row)
    names = [s["name"] for s in schema]
    if not dest.exists():
        dest.parent.mkdir(exist_ok=True, parents=True)
        with TemporaryDirectory(dir=dest.parent) as temp:
            db_path = Path(temp) / "snapshot"
            with closing(sqlite3.connect(db_path)) as db, db:
                fields = ", ".join(quote(s["name"]) + " " + s["type"] for s in schema)
                db.execute("CREATE TABLE records (" + fields + ")")
                db.executemany("INSERT INTO records VALUES (" + ",".join("?" for _ in names) + ")", rows())
            db_path.replace(dest)
    with closing(sqlite3.connect(dest.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        fields = [(r[1], r[2]) for r in db.execute("PRAGMA table_info(records)")]
        if fields != [(s["name"], s["type"]) for s in schema]:
            raise ValueError("snapshot columns do not match the source")
        if row_digest(db.execute("SELECT * FROM records ORDER BY rowid")) != row_digest(rows()):
            raise ValueError("snapshot rows do not match the source")
    return original.metadata.num_rows


def table_schema(sample):
    fields = []
    for col in sample.schema:
        kind = str(col.type)
        sql_type = "INTEGER" if kind.startswith(("int", "uint", "bool")) else "REAL" if kind in ("float", "double") else "TEXT"
        name = re.sub(r"<gx:[^>]+>$", "", col.name)
        examples = preview_values(name, (scalar(v) for v in sample[col.name].to_pylist()))
        fields.append({"name": name, "type": sql_type, "examples": examples})
    if len({f["name"].casefold() for f in fields}) != len(fields):
        raise ValueError("ambiguous normalized column names")
    return fields


def prepare(root, fetch=False):
    import pyarrow.parquet as pq
    cases = []
    with cache_writer(root):
        check_sources(root, fetch)
        for split, folders in SPLITS.items():
            for folder in folders:
                data = root / "data" / folder
                sample = pq.read_table(data / "sample.parquet")
                schema = table_schema(sample)
                counts = {}
                for name in ("sample", "all"):
                    counts[name] = make_snapshot(data / (name + ".parquet"), root / "db" / folder / (name + ".sqlite"),
                                                 sample.column_names, schema)
                questions = pq.read_table(data / "qa.parquet", columns=["question", "sample_answer", "type"]).to_pylist()
                indices = []
                for kind in sorted({q["type"] for q in questions}):
                    group = (i for i, q in enumerate(questions) if q["type"] == kind)
                    indices.extend(sorted(group, key=lambda i: hashlib.sha256(
                        f"clawrouter-unit-example-v1/{folder}/{i}".encode()).digest())[:2])
                for i in sorted(indices):
                    q = questions[i]
                    cases.append({"id": f"{folder}/{i}", "dataset": folder, "split": split, "index": i,
                                  "question": q["question"], "type": q["type"], "example": q["sample_answer"],
                                  "schema": schema, "rows": counts["all"], "sample_rows": counts["sample"]})
        if hashlib.sha256(compact(cases).encode()).hexdigest() != CASES:
            raise ValueError("prepared cases differ from the frozen input manifest")
    return cases


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root", type=Path)
    ap.add_argument("--fetch", action="store_true", help="download missing pinned Parquet files")
    args = ap.parse_args()
    print(compact(prepare(args.root, args.fetch)))
