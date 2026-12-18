import json
import unittest
from pathlib import Path

from replay import load


class WriterStudyTest(unittest.TestCase):
    def test_writers_and_supervised_repairs_remain_distinct(self):
        study, patches = load()
        self.assertEqual(len(patches), 8)
        results = study["results"]
        self.assertEqual(
            sum(r["tariff_micros"] for r in results.values() if r["kind"] == "model"),
            1358884,
        )
        self.assertEqual(results["mixedB"]["drafts"], ["S1", "O0"])
        self.assertEqual(results["sameA"]["registered_collected"], 0)
        for name in ["directA", "mixedA"]:
            after = results[name + "-state-repair"]
            self.assertEqual((after["kind"], after["parent"]), ("supervised", name))
            self.assertEqual(
                (results[name]["registered_passed"], after["registered_passed"]),
                (9, 10),
            )

    def test_the_same_browser_entries_reach_different_branches(self):
        results = json.loads(
            Path(__file__).with_name("action-results.json").read_text()
        )
        for name in ["directA", "mixedA"]:
            before, after = results[name], results[name + "-state-repair"]
            self.assertEqual(before["discard_entries"], after["discard_entries"])
            self.assertEqual(before["discard_entries"], [["discard", "discard"]])
            self.assertEqual(before["discard_state"]["action"], "save")
            self.assertEqual(after["discard_state"]["action"], "discard")
            self.assertEqual(len(before["passed"]), 10)
            self.assertEqual((len(after["passed"]), after["failed"]), (26, []))
