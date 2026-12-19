import unittest

from boundary_relay import summarize
from replay import load_json


class BoundaryRelayTest(unittest.TestCase):
    def test_location_and_author_controls(self):
        data = load_json("boundary-relay.json")
        results = summarize(data)
        self.assertEqual(sum(row["tariff_micros"] for row in results.values()), 94312)
        self.assertEqual(data["arms"]["boundaryTrace"]["edits"], data["arms"]["boundaryPlain"]["edits"])
        self.assertEqual(data["arms"]["helperTrace"]["edits"], [])
        self.assertEqual(data["trace"]["seen"][0]["path"], "isort/output.py")
        for name, row in results.items():
            edited = name in ("boundaryTrace", "boundaryPlain")
            self.assertEqual(row["accepted"], edited)
            self.assertEqual(row["mypy_callers"], 7 if edited else 6)
            self.assertEqual(row["extra_callers"], 4 if edited else 1)
            self.assertFalse(row["registered_failures"] or row["broader_failures"])
            self.assertFalse(row["prefix_failures"] or row["ordinary_failures"])

    def test_caller_edit_without_the_earlier_helper(self):
        data = load_json("boundary-relay.json")
        for row in data["original_helper_controls"].values():
            self.assertEqual(len(row["registered_failed"]), 1)
            self.assertEqual(sum(not failures for failures in row["mypy"].values()), 3)
            self.assertTrue(row["ordinary_output_preserved"])
        self.assertEqual(data["expanded"]["baseline_counts"], {"passed": 336, "failed": 4, "skipped": 1})

    def test_wrong_source_or_gate_is_rejected(self):
        for error in ("start", "gate"):
            data = load_json("boundary-relay.json")
            if error == "start":
                data["arms"]["boundaryTrace"]["before"]["isort/output.py"] = "0" * 64
            else:
                data["decisions"]["boundaryTrace"]["accepted"] = False
            with self.subTest(error=error), self.assertRaises(ValueError):
                summarize(data)


if __name__ == "__main__":
    unittest.main()
