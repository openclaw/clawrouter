import json
import unittest

from pool_composition import DATA, covers, replay


class PoolCompositionTests(unittest.TestCase):
    def test_replay_preserves_the_complete_pair_denominator(self):
        data = json.loads(DATA.read_bytes())
        report = replay(data)
        self.assertEqual(len(data["drafts"]), 15)
        self.assertTrue(data["drafts"]["D2"]["empty"])
        self.assertEqual(sum(v["attempts"] for v in report["groups"].values()), 91)
        self.assertEqual(sum(v["clean"] for v in report["groups"].values()), 49)
        self.assertEqual(len({v["source_sha256"] for v in data["merges"].values() if v is not None}), 49)
        self.assertEqual(report["originalEnvelope"], [12, 4, 1, 3, 309])
        self.assertEqual(report["mergedEnvelope"], report["draftScores"]["O0"])
        self.assertEqual(report["aboveBothParentScores"], ["D0/D3", "D0/O2", "D1/S0"])
        self.assertEqual(report["strictlyCoversBoth"], ["D0/D3", "D0/O2", "D1/O2", "D1/S0", "O2/S2"])
        self.assertEqual(report["coversBothAndAddsObservation"], [])
        self.assertEqual(report["aboveOriginalEnvelope"], [])
        self.assertEqual(report["aboveOriginalAndSameFamily"], [])
        self.assertEqual(report["abovePriorAstraEnvelope"], [])
        self.assertEqual(report["priorAstraEnvelope"], [14, 5, 4, 3, 309])

    def test_equal_counts_cannot_hide_a_dropped_caller_or_new_registered_failure(self):
        source = {"valid_callers": ["original"], "matched_styles": ["inline-enum"], "failed_nodes": ["a"]}
        self.assertFalse(covers({**source, "valid_callers": ["other"]}, source))
        self.assertFalse(covers({**source, "failed_nodes": ["b"]}, source))
        self.assertFalse(covers({**source, "matched_styles": []}, source))
        self.assertTrue(covers({**source, "valid_callers": ["original", "other"], "failed_nodes": []}, source))

    def test_missing_pair_is_rejected(self):
        data = json.loads(DATA.read_bytes())
        data["merges"].pop("D0/D1")
        with self.assertRaises(ValueError):
            replay(data)


if __name__ == "__main__":
    unittest.main()
