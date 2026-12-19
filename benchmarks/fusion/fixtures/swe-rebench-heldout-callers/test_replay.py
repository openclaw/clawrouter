import copy
import hashlib
import json
import unittest

from dependency_removal import A, B, C, ROOT as GRAPH_ROOT, reachable
from import_comments import ALIAS, HEADER, signature, statement
from replay import ROOT, expand, replay
from selection import choices


class HeldoutCallers(unittest.TestCase):
    def setUp(self):
        self.study = json.loads((ROOT / "study.json").read_bytes())

    def test_sealed_decisions_and_grades(self):
        decisions, outcomes = replay(self.study)
        for name, digest in self.study["observer_sha256"].items():
            self.assertEqual(hashlib.sha256((ROOT / name).read_bytes() + b"\n").hexdigest(), digest)
        self.assertEqual(set(decisions), {"fromager", "isort"})
        for rows in decisions.values():
            self.assertEqual(len(rows), 20)
            self.assertTrue(all(not row["attempted"] and row["selected"] == row["primary"] for row in rows))
        self.assertTrue(all(row == {"heldout": 6, "registered_solve": True} for row in outcomes["fromager"].values()))
        self.assertTrue(all(not row["registered_solve"] for row in outcomes["isort"].values()))
        self.assertEqual([n for n, row in outcomes["isort"].items() if row["heldout"] != 4], ["O1"])

    def test_peer_must_pass_both_cases(self):
        public = {f"{m}{i}": {"a": {"x": False}, "b": {"y": True}} for m in "OS" for i in range(5)}
        public["S1"]["a"]["x"] = True
        first = choices(public)[:2]
        self.assertEqual([row["selected"] for row in first], ["O0", "S1"])

    def test_unknown_failed_result_is_rejected(self):
        groups = copy.deepcopy(self.study["projects"]["isort"]["observations"])
        groups[0]["failed"].append("withheld/unknown/directives")
        with self.assertRaises(ValueError):
            expand("isort", groups)

    def test_oracles_distinguish_the_regressions(self):
        edges = [(GRAPH_ROOT, A), (GRAPH_ROOT, B), (B, C), (B, C), (A, C)]
        retained, remaining_edges = reachable(edges, {A})
        self.assertEqual(retained, {GRAPH_ROOT, B, C})
        self.assertEqual(remaining_edges[(B, C)], 2)
        header = statement(header=HEADER)
        alias = statement().replace(ALIAS + ",", ALIAS + ",  " + HEADER)
        self.assertEqual(signature(header)[0], signature(alias)[0])
        self.assertNotEqual(signature(header)[1], signature(alias)[1])


if __name__ == "__main__":
    unittest.main()
