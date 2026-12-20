"""Propose an explicit integer cell, optionally confirming with one local model."""
import argparse
import json
import re
import sys
import unicodedata

from run_local import completed_proposal, local_chat, request_for
from table_witness import abstain, context_id, integer_cell

COMPARISONS = re.compile(
    r"\b(?:sum|average|mean|count|total|maximum|minimum|max|min|most|least|greatest|smallest|"
    r"highest|lowest|largest|fewest|more|less|greater|fewer|over|under|above|below|between|"
    r"before|after|except|excluding|not|or|and|first|last|combined|difference)\b"
)


def words(text):
    return tuple(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold()))


def occurrences(sequence, phrase):
    if not phrase:
        return []
    return [(i, i + len(phrase)) for i in range(len(sequence) - len(phrase) + 1)
            if sequence[i:i + len(phrase)] == phrase]


def lookup(table, question):
    terms = words(question)
    if not terms or COMPARISONS.search(" ".join(terms)):
        return None
    header, *rows = table
    columns = [j for j, name in enumerate(header)
               if occurrences(terms, words(name)) and any(integer_cell(row[j]) is not None for row in rows)]
    if len(columns) != 1:
        return None
    target = columns[0]
    header_spans = occurrences(terms, words(header[target]))
    matched_rows = set()
    name_numbers = set()
    for i, row in enumerate(rows):
        for j, cell in enumerate(row):
            label = words(cell)
            if j == target or len("".join(label)) < 4 or not any(word.isalpha() for word in label):
                continue
            for lo, hi in occurrences(terms, label):
                # A mention of "Team Score" cannot identify a row called "Team".
                # A longer label like "8 laps" can identify a row if "Laps" also occurs separately.
                if (any(start <= lo and hi <= end for start, end in header_spans)
                        or not any(hi <= start or end <= lo for start, end in header_spans)):
                    continue
                matched_rows.add(i)
                name_numbers.update(word for word in label if word.isdigit())
    if len(matched_rows) != 1 or any(word.isdigit() and word not in name_numbers for word in terms):
        return None
    i = matched_rows.pop()
    value = integer_cell(rows[i][target])
    return None if value is None else {"row": i + 1, "column": target + 1, "value": value}


def run_lookup(context, model=None, seed=41, invoke=local_chat):
    digest = context_id(context)
    if model is not None and (not isinstance(model, str) or not model.strip()):
        raise ValueError("expected a nonblank model name")
    # Use the same bounded input as the benchmark in both local and model-confirmed runs.
    body = request_for(context, model, seed, "direct")
    candidate = lookup(context["table"], context["question"])
    if candidate is None:
        return {**abstain("no_literal_lookup"), "calls": 0}
    evidence = {"context_id": digest, "op": "read_cell", "rows": [candidate["row"]], "column": candidate["column"]}
    if model is None:
        return {"status": "proposed", "answer": candidate["value"], "evidence": evidence, "calls": 0}
    response = invoke(body)
    if not isinstance(response, dict):
        raise ValueError("unexpected Ollama response")
    proposal = completed_proposal(response, model)
    if not isinstance(proposal, dict) or set(proposal) != {"answer"} or type(proposal["answer"]) is not int:
        return {**abstain("unavailable_reading"), "calls": 1}
    if proposal["answer"] != candidate["value"]:
        return {**abstain("different_values"), "calls": 1}
    return {"status": "accepted", "answer": candidate["value"], "evidence": evidence, "calls": 1}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confirm-with", metavar="MODEL")
    parser.add_argument("--seed", type=int, default=41)
    opts = parser.parse_args()
    try:
        print(json.dumps(run_lookup(json.load(sys.stdin), opts.confirm_with, opts.seed)))
    except (OSError, ValueError, TypeError) as exc:
        parser.exit(2, f"lookup failed: {exc}\n")
