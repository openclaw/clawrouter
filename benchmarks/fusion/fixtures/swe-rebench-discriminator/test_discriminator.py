import json
from pathlib import Path
import unittest

from cases import CASES, HELD, examples, wrong_primitive
from replay import choices, score
from revision import revision

ROOT = Path(__file__).resolve().parent


class DiscriminatorTests(unittest.TestCase):
    def test_cases_match_their_branch_mappings(self):
        self.assertEqual(len(set(r[0] for r in CASES)), 20)
        self.assertEqual(len(HELD), 7)
        for case, schema, tags in examples():
            model = schema["components"]["schemas"]["Base"]
            keys = tuple(str(v).lower() if type(v) is bool else str(v) for v in tags)
            self.assertEqual(list(model["discriminator"]["mapping"]), list(keys), case)
            for tag in tags:
                opposite = wrong_primitive(tag)
                self.assertFalse(any(type(v) is type(opposite) and v == opposite for v in tags), case)
        by_case = {name: s for name, s, _ in examples()}
        ref = by_case["ref-no-enum"]["components"]["schemas"]
        self.assertEqual(ref["FooTag"], {"type": "integer"})
        self.assertEqual(ref["Foo"]["properties"]["kind"], {"$ref": "#/components/schemas/FooTag"})
        self.assertEqual(by_case["integer-in-allOf-subschema"]["components"]["schemas"]["Foo"]
                         ["properties"]["kind"], {"allOf": [{"type": "integer", "enum": [-3]}]})

    def test_public_gate_retains_anchor_if_a_control_regresses(self):
        rows = json.loads((ROOT / "observations.json").read_bytes())
        rows["handoff/mixed"] = ["original", "ref-no-enum"]
        self.assertEqual(choices(rows)["handoff"]["mixed"], "O0")
        rows["retrieval/expandedA"] = ["original", "keep-string", "integer-in-allOf-subschema"]
        self.assertEqual(choices(rows)["retrieval"]["expandedA"], "handoff/directA")

    def test_registered_replay_preserves_all_denominators(self):
        obs = json.loads((ROOT / "observations.json").read_bytes())
        grades = json.loads((ROOT / "grades.json").read_bytes())
        matched = json.loads((ROOT / "matched.json").read_bytes())
        registered = json.loads((ROOT / "registered.json").read_bytes())
        audit = json.loads((ROOT / "schema-audit.json").read_bytes())
        report = score(obs, grades, matched, registered, audit)
        self.assertEqual(len(report), 33)
        self.assertEqual(report["parent"]["target"], 0)
        self.assertEqual(report["reference"]["preservation"], 309)
        self.assertTrue(report["reference"]["officialSolved"])
        self.assertEqual((report["O0"]["caller"], report["handoff/mixed"]["caller"]), (13, 17))
        self.assertEqual(report["handoff/mixed"]["held"], 6)
        self.assertEqual(report["handoff/directA"]["preservation"], 308)
        self.assertEqual(report["O0"]["matchedPairs"], 1)
        self.assertEqual(report["retrieval/limited"]["matchedPairs"], 4)
        self.assertEqual(report["retrieval/limited"]["held"], 7)
        self.assertEqual(len(audit["caller"]["unambiguous"]), 15)
        self.assertEqual(len(set(audit["caller"]["unambiguous"]) & HELD), 5)
        for name in ("O0", "handoff/evidence"):
            self.assertEqual((report[name]["unambiguousCaller"], report[name]["unambiguousHeld"]), (12, 4))
        self.assertEqual(report["retrieval/limited"]["unambiguousCaller"], 14)
        self.assertEqual(report["retrieval/limited"]["unambiguousHeld"], 5)
        self.assertEqual({r["partialMappingGeneratorExit"] for k, r in report.items() if k != "reference"}, {2})
        self.assertEqual(report["reference"]["partialMappingGeneratorExit"], 0)
        pairs = json.loads((ROOT / "compositions.json").read_bytes())
        self.assertEqual(len(pairs), 20)
        novel = {p["selected"] for p in pairs.values() if p["selected"].startswith("compose/")}
        self.assertEqual(len(novel), 12)
        self.assertTrue(all(report[n]["matchedPairs"] == 4 and report[n]["held"] == 7 for n in novel))
        self.assertEqual(max(report[n]["preservation"] for n in novel), 308)
        for pair, row in pairs.items():
            if row["conflicts"]:
                self.assertEqual(row["selected"], "handoff/" + pair.split("/")[0])
            else:
                self.assertEqual(len(row["digest"]), 64)

    def test_all_incremental_revision_bytes_and_costs(self):
        self.assertTrue(revision("O0").startswith(b"diff --git a/src/"))
        meta = json.loads((ROOT / "study.json").read_bytes())
        requests = json.loads((ROOT / "requests.json").read_bytes())
        n_calls = 0
        for name, stage in meta["stages"].items():
            self.assertEqual(stage["arms"].keys(), requests["stages"][name]["calls"].keys())
            for unit in ("tariff_usd_micros", "gateway_usd_micros"):
                self.assertEqual(stage[unit], sum(r[unit] for r in stage["arms"].values()))
            for arm, row in stage["arms"].items():
                if "delta_sha256" in row:
                    self.assertTrue(revision(name + "/" + arm).startswith(b"--- a/src/"))
            n_calls += len(stage["arms"])
        self.assertEqual(n_calls, 12)


if __name__ == "__main__":
    unittest.main()
