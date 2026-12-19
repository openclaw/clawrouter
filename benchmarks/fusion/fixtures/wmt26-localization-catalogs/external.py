"""Compare published Wayfinder catalogs with fixed frontier models at the original application keys."""
import argparse
import json
from pathlib import Path
from statistics import mean

from build import controls, read_documents, read_flat, rows_by_document, segments, verified_parquet, votes_for_keys


def summarize(rows):
    covered = [r for r in rows if r["covered"]]
    fields = [v for r in covered for v in r["votes"]]
    return {"eligible": len(rows), "catalogs": len(covered),
            "intact": [sum(r["intact"][i] for r in covered) for i in (0, 1)],
            "normalized": [sum(r["normalized"][i] for r in covered) for i in (0, 1)],
            "both_intact": sum(all(r["intact"]) for r in covered),
            "docs_with_votes": sum(bool(r["votes"]) for r in covered),
            "distinct_families_with_votes": len({r["family"] for r in covered if r["votes"]}),
            "targets_with_votes": len({r["lang"] for r in covered if r["votes"]}),
            "rated_fields": len(fields), "means": [mean(v[i] for v in fields) for i in (0, 1)] if fields else None,
            "win_tie_loss": [sum(a > b for a, b in fields), sum(a == b for a, b in fields), sum(a < b for a, b in fields)]}


def compare(documents, segment_rows):
    segments_by_doc = rows_by_document(segment_rows)
    comparisons = {}
    for peer in ("GPT 5.5", "Gemini 3.1 Pro"):
        rows = []
        for doc, row in documents.items():
            source, ok = read_flat(row["src"])
            if not ok or not source or not all(v.strip() and segments.names(v) is not None for v in source.values()):
                continue
            texts = [row.get(m, {}).get("hypothesis") for m in ("Wayfinder", peer)]
            covered = all(isinstance(t, str) and t.strip() for t in texts)
            case = {"family": doc.split("_###_")[-1], "lang": row["lang"], "covered": covered}
            rows.append(case)
            if not covered:
                continue
            parsed = [controls(source, text, False) for text in texts]
            case["intact"] = [x[2] for x in parsed]
            case["normalized"] = [good.keys() == source.keys() for _, good, _ in parsed]
            for complete, (_, good, _) in zip(case["normalized"], parsed):
                if complete and any(segments.render_check(good[k], segments.names(s)) != "pass" for k, s in source.items()):
                    raise ValueError("catalog passed the literal check but failed rendering")
            ratings = {}
            if all(case["intact"]):
                ratings = votes_for_keys(segments_by_doc[doc], source, parsed[0][0], parsed[1][0], "Wayfinder", peer)
            case["votes"] = [[mean(vals) for vals in zip(*pairs, strict=True)] for pairs in ratings.values()]
        comparisons[peer] = {"all": summarize(rows), "primary": summarize([r for r in rows if r["lang"] != "arz_Arab"])}
    return comparisons


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("general_mt", type=Path)
    parser.add_argument("grand", type=Path)
    args = parser.parse_args()
    documents = read_documents(args.general_mt, models=("Wayfinder", "GPT 5.5", "Gemini 3.1 Pro"))
    print(json.dumps(compare(documents, segments.software_rows(verified_parquet(args.grand))), indent=2))
