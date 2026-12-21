"""Qualify quote-supported peer substitutions for a 120B reader on new handbooks."""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from handbook_source import DOCUMENTS, document_text
from quote import PassageIndex, read_with_evidence
from study import PANEL, choose, cluster_interval, compare, observations


def unique(rows):
    kept, repeats = {}, Counter()
    for r in sorted(rows, key=lambda r: r["doc"]):
        key = (DOCUMENTS[r["doc"]]["sha256"], r["question"])
        if key not in kept:
            kept[key] = r
            continue
        if kept[key]["annotation"] != r["annotation"]:
            raise ValueError("same question on identical PDF has conflicting source annotations")
        repeats["identical_question"] += 1
        repeats["different_predictions"] += kept[key]["predictions"] != r["predictions"]
    return kept, repeats


def evaluate(rows, documents):
    kept, duplicates = unique(rows)
    indices = {key: PassageIndex(pages) for key, pages in documents.items()}
    groups, results, calls, changes = defaultdict(list), [], Counter(), defaultdict(Counter)
    coverage = 0
    for (digest, question), row in kept.items():
        idx = indices[digest]
        top = idx.retrieve(question)
        coverage += bool(top)
        predictions, grades = row["predictions"], row["grades"]
        callbacks = [lambda m=m: predictions[m] for m in PANEL]
        observed = dict(grades)
        selected, _, n, _, _ = choose(predictions)
        observed["vote"] = grades.get(selected, 0)
        calls["vote"] += n
        for method, passages in [("retrieved", top), ("whole_document", idx.passages)]:
            reader, count = read_with_evidence(question, passages, callbacks)
            observed[method] = grades[PANEL[reader]]
            calls[method] += count
            if reader:
                change = observed[method] - grades[PANEL[0]]
                changes[method]["wins" if change > 0 else "losses" if change < 0 else "ties"] += 1
        groups[digest].append(len(results))
        results.append(observed)
    scores = {m: mean(row[m] for row in results) for m in results[0]}
    macro = {m: mean(mean(results[i][m] for i in ids) for ids in groups.values()) for m in scores}
    def pairing(m):
        return compare([r[m] for r in results], [r[PANEL[0]] for r in results])
    intervals = {m: cluster_interval(list(groups.values()), [r[m] - r[PANEL[0]] for r in results])
                 for m in ("retrieved", "vote", "whole_document")}
    return dict(input_rows=len(rows), questions=len(kept), filenames=len(DOCUMENTS), documents=len(groups),
                duplicates=duplicates, retrieved_passages_for=coverage, empty_documents=sum(not i.passages for i in indices.values()),
                scores=scores, document_means=macro, calls=calls, substitutions=dict(changes),
                vs_120b={m: pairing(m) for m in ("retrieved", "vote", "whole_document")}, paired_document_intervals=intervals)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="fetch only missing pinned handbook PDFs")
    args = parser.parse_args()
    rows = observations(args.cache, documents=DOCUMENTS)
    print(json.dumps(evaluate(rows, document_text(args.cache, args.fetch)), indent=2))
