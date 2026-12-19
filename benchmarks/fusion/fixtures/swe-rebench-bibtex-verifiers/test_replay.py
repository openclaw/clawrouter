import copy
import json
import unittest

from bib_probe import examples
from replay import ROOT, score, verify_observations


class BibtexStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / "run.json").read_bytes())
        cls.observed = json.loads((ROOT / "observations.json").read_bytes())

    def test_released_and_document_results(self):
        self.assertEqual({a: (s["target"], s["preservation"], s["documents"]) for a, s in score().items()}, {
            "parent": (0, 21, 14), "direct": (3, 21, 22), "neutral": (3, 21, 22),
            "grounded": (6, 21, 26), "reference": (6, 21, 22),
        })

    def test_executed_feedback_and_deterministic_control(self):
        trigger = self.manifest["trigger"]
        self.assertIn(trigger, self.manifest["verifiers"]["shared"]["case_ids"])
        self.assertIn(trigger, self.manifest["suites"]["fixed_three"])
        self.assertFalse(self.observed["direct"][trigger]["pass"])
        self.assertFalse(self.observed["neutral"][trigger]["pass"])
        self.assertTrue(self.observed["grounded"][trigger]["pass"])

    def test_wire_qualification_and_suite_overlap(self):
        verifiers = self.manifest["verifiers"]
        self.assertEqual(verifiers["shared"]["case_ids"], verifiers["retry"]["case_ids"])
        self.assertEqual((verifiers["cross"]["finish"], verifiers["cross"]["output_tokens"],
                          verifiers["cross"]["case_ids"]), ("length", 650, None))

    def test_changed_failure_details_are_rejected(self):
        observed = copy.deepcopy(self.observed["direct"])
        observed[self.manifest["trigger"]]["blocks"] = [["unexpected"]]
        with self.assertRaisesRegex(ValueError, "output changed"):
            verify_observations("direct", observed, self.manifest)

    def test_inventory_and_inconsistent_verdict_are_rejected(self):
        observed = copy.deepcopy(self.observed["grounded"])
        key = next(iter(examples()))
        observed[key]["pass"] = not observed[key]["pass"]
        with self.assertRaisesRegex(ValueError, "inconsistent verdict"):
            verify_observations("grounded", observed, self.manifest)
        del observed[key]
        with self.assertRaisesRegex(ValueError, "inventory"):
            verify_observations("grounded", observed, self.manifest)
