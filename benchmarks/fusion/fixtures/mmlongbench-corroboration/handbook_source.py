"""Resolve pinned public handbook PDFs once per unique document content."""
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from urllib.request import urlopen

REVISION = "2ff6aa9237fc777b6627dc57a486e9225ac5fb86"
DOCUMENTS = json.loads(Path(__file__).with_name("handbooks.json").read_text())


def pdf_path(cache, name, fetch=False):
    meta = DOCUMENTS[name]
    directory = cache / "handbooks"
    path = directory / (meta["sha256"] + ".pdf")
    if not path.exists() and fetch:
        url = f"https://huggingface.co/datasets/yubo2333/MMLongBench-Doc/resolve/{REVISION}/documents/{quote(name)}"
        directory.mkdir(parents=True, exist_ok=True)
        with urlopen(url, timeout=60) as response:
            data = response.read(meta["size"] + 1)
        if len(data) != meta["size"] or hashlib.sha256(data).hexdigest() != meta["sha256"]:
            raise ValueError("download differs from pinned PDF")
        with NamedTemporaryFile(dir=directory, delete=False) as temp:
            tmp = Path(temp.name)
        try:
            tmp.write_bytes(data)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    if path.stat().st_size != meta["size"]:
        raise ValueError("wrong cached PDF size")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != meta["sha256"]:
            raise ValueError("wrong cached PDF content")
    return path


def document_text(cache, fetch):
    documents = {}
    for name, meta in DOCUMENTS.items():
        digest = meta["sha256"]
        if digest not in documents:
            path = pdf_path(cache, name, fetch)
            data = subprocess.check_output(["pdftotext", "-layout", "-enc", "UTF-8", str(path), "-"])
            documents[digest] = data.decode("utf-8").split("\f")
    return documents
