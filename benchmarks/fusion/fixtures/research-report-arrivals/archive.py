"""Build equality observations from pinned reports, reference criteria and arrival counts."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from pathlib import Path

REPORTS = {
    "gemini": ("Gemini3-Pro-DeepResearch-120.md", "9b6243ea759c03cc805ab39da91596e8c148004d9d15de5af04aef419ab4f5a7"),
    "perplexity": ("Perplexity-Research-120.md", "a8c18f69df44b55f22959da95e8f6cf512d25dadbbbe24e63dbd279608091b57"),
    "doubao": ("Doubao-DeepResearch-120.md", "5b4a8675a34586d88a03681ba223dd169410386607977eadba1198e57ce235e4"),
}
O3_FILE = "GPT-o3-DeepResearch-120.docx"
O3_SHA = "a2ec8db76bdb710f4e00b47cfba950b9aa1d898042f7326d109895cb8fd52d34"
QWEN_FILE = "Qwen-3-Max-DeepResearch-120.pdf"
QWEN_SHA = "b446b8e0d26017e4a371ca0b9a3bd864a9b39d3b5b16d922c120518a7420c845"
RUBRIC_SHA = "263aaabb8c279fb16cbe7c9499afe82d657a8ab3ccfb07ace084387e367d921a"
SERIES_SHA = "a08d783bcdc4af27f3de77a6021df5e77a3d297f8fd5ea52752dbadaf56c6735"
COUNTRIES = {
    "Albania": "ALB", "Bosnia and Herzegovina": "BIH", "Croatia": "HRV",
    "Cyprus": "CYP", "France": "FRA", "Greece": "GRC", "Italy": "ITA",
    "Malta": "MLT", "Monaco": "MCO", "Montenegro": "MNE", "Slovenia": "SVN",
    "Spain": "ESP", "Turkey": "TUR",
}
YEARS = [str(y) for y in range(2010, 2021)]


def verified_bytes(path, digest):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"input changed: {path.name}")
    return raw


def cells(line):
    return [cell.strip().replace("**", "") for cell in line.strip("|").split("|")]


def report_values(text):
    lines = text.splitlines()
    header = next(i for i, line in enumerate(lines) if line.startswith("|") and cells(line)[2:] == YEARS)
    result = {}
    for line in lines[header + 2:header + 2 + len(COUNTRIES)]:
        name, _, *values = cells(line)
        country = COUNTRIES["Bosnia and Herzegovina" if name == "Bosnia & Herz." else name]
        for year, value in zip(YEARS, values, strict=True):
            result[country, year] = None if value == "—" else Decimal(value.replace(",", ""))
    if len(result) != len(COUNTRIES) * len(YEARS):
        raise ValueError("incomplete report table")
    return result


def o3_values(path):
    checked = verified_bytes(path, O3_SHA)
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    with zipfile.ZipFile(BytesIO(checked)) as document:
        root = ET.fromstring(document.read("word/document.xml"))
    table = root.find(".//w:tbl", ns)
    rows = [["".join(t.text or "" for t in cell.findall(".//w:t", ns)) for cell in row.findall("w:tc", ns)]
            for row in table.findall("w:tr", ns)]
    if rows[0][2:] != YEARS:
        raise ValueError("unexpected OpenAI report header")
    result = {}
    for name, _, *cells in rows[1:]:
        country = COUNTRIES[name.replace(" & ", " and ")]
        for year, cell in zip(YEARS, cells, strict=True):
            value = re.fullmatch(r"([\d,]+)(?:\[\d+\])*", cell)
            if not value:
                raise ValueError("unexpected OpenAI table value")
            result[country, year] = Decimal(value[1].replace(",", ""))
    if len(result) != len(COUNTRIES) * len(YEARS):
        raise ValueError("incomplete OpenAI table")
    return result


def qwen_values(path):
    pdf = verified_bytes(path, QWEN_SHA)
    text = subprocess.run(["pdftotext", "-layout", "-f", "2", "-l", "3", "-", "-"],
                          input=pdf, stdout=subprocess.PIPE, check=True).stdout.decode()
    result = {}
    for page in text.split("\f"):
        lines = page.splitlines()
        header = next((i for i, line in enumerate(lines) if line.split() == ["Country", *YEARS[:-1]]), None)
        if header is None:
            continue
        for line in lines[header + 1:]:
            fields = line.split()
            if not fields:
                continue
            country = COUNTRIES.get(fields[0])
            if fields[:2] == ["Bosnia", "and"]:
                country, values = "BIH", fields[2:]
            else:
                values = fields[1:]
            if not country or len(values) != len(YEARS) - 1:
                continue
            for year, value in zip(YEARS[:-1], values, strict=True):
                result[country, year] = None if value == ".." else Decimal(value.replace(",", ""))
    if len(result) != len(COUNTRIES) * (len(YEARS) - 1):
        raise ValueError("incomplete visible Qwen table")
    return result


def reference_values(text):
    case = next(row for row in map(json.loads, text.splitlines()) if row["idx"] == 120)
    pattern = re.compile(r"Clearly state that (.+?)'s tourist arrivals in (\d{4}) were ([\d,.]+) thousand people")
    result = {}
    for criterion in case["content"]["rubric"]["info_recall"]:
        match = pattern.fullmatch(criterion)
        if match:
            name, year, value = match.groups()
            result[COUNTRIES[name], year] = Decimal(value.replace(",", ""))
    if len(result) != 140:
        raise ValueError("unexpected arrival reference coverage")
    return result


def world_bank_values(path):
    with path.open(newline="") as source:
        series = sorted((r["country"], r["year"], json.loads(r["arrivals"]) if r["arrivals"] else None)
                        for r in csv.DictReader(source))
    if hashlib.sha256(json.dumps(series, separators=(",", ":")).encode()).hexdigest() != SERIES_SHA:
        raise ValueError("arrival series changed from the benchmark snapshot")
    return {(c, y): (Decimal(str(v)) / 1000).quantize(Decimal(1), rounding=ROUND_HALF_UP)
            for c, y, v in series if v is not None}


def write_observations(root, stream):
    reports = {name: report_values(verified_bytes(root / file, sha).decode()) for name, (file, sha) in REPORTS.items()}
    reports.update(o3=o3_values(root / O3_FILE), qwen=qwen_values(root / QWEN_FILE))
    reference = reference_values(verified_bytes(root / "tasks_and_rubrics.jsonl", RUBRIC_SHA).decode())
    series = world_bank_values(Path(__file__).with_name("arrival-series.csv"))
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(["country", "year", *reports, "world_bank", "reference"])
    for key in sorted(reference):
        values = [report.get(key) for report in reports.values()] + [series.get(key), reference[key]]
        labels = {}
        writer.writerow([*key, *["" if v is None else labels.setdefault(v, str(len(labels) + 1)) for v in values]])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    write_observations(parser.parse_args().inputs, sys.stdout)
