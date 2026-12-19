import copy
import unittest

import replay


class RoutingReplayTests(unittest.TestCase):
    def test_recorded_decisions_bind_public_gate_and_source(self):
        cases = replay.read_json(replay.ROOT / "results.json")
        cohort = replay.read_json(replay.ROOT / "cohort.json")
        replay.verify(cases, cohort)
        changed = copy.deepcopy(cases)
        changed["cases"]["scipy"]["choice"]["trigger_planner"] = True
        with self.assertRaisesRegex(ValueError, "sealed route"):
            replay.verify(changed, cohort)

    def test_one_failed_control_triggers_escalation(self):
        gate = {"passed": False, "results": {"issue": {"passed": True}, "control": {"passed": False}}}
        self.assertEqual(replay.decision(gate), "escalate")
        gate["passed"] = True
        with self.assertRaisesRegex(ValueError, "disagrees"):
            replay.decision(gate)

    def test_released_parser_uses_last_status_for_whitespace_shortened_id(self):
        log = "FAILED a::p[x at 1] - error\nPASSED a::p[x at 2]\nPASSED a::control\n"
        results = replay.pytest_statuses(log)
        groups = {"FAIL_TO_PASS": ["a::p[x"], "PASS_TO_PASS": ["a::control"]}
        record = replay.grade(groups, results)
        self.assertEqual(record["counts"]["FAIL_TO_PASS"], {"PASSED": 1})
        self.assertNotEqual(record["sha256"], replay.grade(groups, {**results, "a::p[x": "FAILED"})["sha256"])

    def test_missing_and_duplicate_grade_ids_are_rejected(self):
        groups = {"FAIL_TO_PASS": ["target"], "PASS_TO_PASS": ["other"]}
        with self.assertRaisesRegex(ValueError, "missing"):
            replay.grade(groups, {"target": "PASSED"})
        with self.assertRaisesRegex(ValueError, "duplicate"):
            replay.grade({**groups, "PASS_TO_PASS": ["target"]}, {"target": "PASSED"})


if __name__ == "__main__":
    unittest.main()
