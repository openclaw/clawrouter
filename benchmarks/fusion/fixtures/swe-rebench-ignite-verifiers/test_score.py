import json
import unittest
from pathlib import Path

from event_probe import BASELINE, FAULTS, case_id, grid
from score import compare, compare_run, observation_digest, load_matrix, parse_cases, released_grades, suite_score


class VerifierTests(unittest.TestCase):
    def test_failed_registration_is_not_a_valid_oracle(self):
        manual = {case_id(c): {"ok": {}} for c in grid()}
        bad = dict(manual)
        bad[case_id(BASELINE[0])] = {"error": "AttributeError", "detail": "missing"}
        self.assertEqual(compare(manual, bad), {case_id(BASELINE[0])})
        with self.assertRaisesRegex(ValueError, "manual registration failed"):
            compare(bad, bad)
        bad.pop(case_id(BASELINE[0]))
        with self.assertRaisesRegex(ValueError, "entire grid"):
            compare(manual, bad)

    def test_crashes_cannot_reproduce_a_return_value_difference(self):
        manual = {case_id(c): {"ok": {"none": [True]}} for c in grid()}
        observed = {key: {"ok": {"none": [False]}} for key in manual}
        crashes = {key: {"error": "ImportError", "detail": "missing dependency"} for key in manual}
        receipts = {"registered": {"manual": observation_digest(manual),
                                    "return_handle": observation_digest(observed)}}
        matrix = {"registered": {"return_handle": set(manual)}}
        self.assertEqual(compare_run(manual, observed, "registered", "return_handle", matrix, receipts), set(manual))
        with self.assertRaisesRegex(ValueError, "program observations"):
            compare_run(manual, crashes, "registered", "return_handle", matrix, receipts)

    def test_invalid_choices_do_not_add_coverage(self):
        valid = {"event": "custom", "lifecycle": "remove", "history": True}
        self.assertEqual(parse_cases([valid, valid, {**valid, "event": "unknown"},
                                      {**valid, "history": 1}, None]), [("custom", "remove", True)])

    def test_both_frozen_suites_expose_filter_loss_after_observation(self):
        matrix = load_matrix()
        run = json.loads((Path(__file__).parent / "run.json").read_bytes())
        for suite in (BASELINE, parse_cases(run["same_family"]["cases"])):
            original = suite_score(suite, matrix["registered"])
            exercised = suite_score(suite, matrix["before_removal"])
            self.assertEqual([f for f in FAULTS if original[f] == 0], ["drop_filter"])
            self.assertTrue(all(exercised[f] for f in FAULTS))
            self.assertEqual(original["direct"], 0)
            self.assertEqual(exercised["direct"], 0)
        self.assertEqual(run["cross_family"]["dispatched"], 0)

    def test_registered_nodes_match_parent_reference_and_model(self):
        grades = released_grades()
        self.assertEqual(grades["parent"], {"FAIL_TO_PASS": 0, "PASS_TO_PASS": 51})
        self.assertEqual(grades["reference"], {"FAIL_TO_PASS": 6, "PASS_TO_PASS": 51})
        self.assertEqual(grades["direct"], grades["reference"])


if __name__ == "__main__":
    unittest.main()
