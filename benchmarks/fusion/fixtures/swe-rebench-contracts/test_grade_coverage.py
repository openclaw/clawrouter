import unittest
from types import SimpleNamespace

from grade_coverage import Witness


class WitnessTests(unittest.TestCase):
    node = "tests/test_lib.py::TestParser::test_case"

    def observe(self, fix, keep, watch=None):
        return Witness({"FAIL_TO_PASS": fix, "PASS_TO_PASS": keep}, watch or self.node)

    def test_partial_registration_and_recorded_phases(self):
        first, second = [self.node + suffix for suffix in ("[1]", "[10]")]
        coverage = self.observe([first, self.node + "_other"], "[]")
        coverage.pytest_collection_finish(SimpleNamespace(items=[
            SimpleNamespace(nodeid=n) for n in [first, second, self.node + "_other"]
        ]))
        coverage.pytest_runtest_logreport(SimpleNamespace(
            nodeid=second, when="setup", outcome="skipped", wasxfail="known bug"
        ))
        result = coverage.result()
        self.assertEqual(result["declared"]["FAIL_TO_PASS"], [first])
        self.assertEqual(set(result["cases"]), {first, second})
        self.assertEqual(result["cases"][first], {"declared_in": ["FAIL_TO_PASS"], "phases": []})
        self.assertEqual(result["cases"][second], {"declared_in": [], "phases": [
            {"phase": "setup", "outcome": "skipped", "wasxfail": True}
        ]})

    def test_definition_designates_parameterized_watch(self):
        exact = self.node + "[1]"
        result = self.observe([], [self.node, self.node + "[10]"], exact).result()
        self.assertEqual(result["declared"]["PASS_TO_PASS"], [self.node])

    def test_skipped_module_and_distinct_grade_files(self):
        grade = "tests/test_settings.py::test_invalid"
        self.assertEqual(self.observe([grade], []).files, ["tests/test_settings.py"])
        coverage = Witness({"FAIL_TO_PASS": [grade], "PASS_TO_PASS": []}, self.node, True)
        coverage.pytest_collectreport(SimpleNamespace(nodeid="tests/test_lib.py", outcome="skipped"))
        self.assertEqual(coverage.files, ["tests/test_lib.py", "tests/test_settings.py"])
        result = coverage.result()
        self.assertEqual(result["cases"], {})
        self.assertEqual(result["collectors"], [{"node": "tests/test_lib.py", "outcome": "skipped"}])
        self.assertEqual(result["declared"]["FAIL_TO_PASS"], [])

    def test_class_collection_error_survives_passing_module(self):
        coverage = self.observe([self.node], [])
        for node, status in [("tests/test_lib.py::TestOther", "failed"),
                             ("tests/test_lib.py::TestParser", "failed"), ("tests/test_lib.py", "passed")]:
            coverage.pytest_collectreport(SimpleNamespace(nodeid=node, outcome=status))
        self.assertEqual(coverage.result()["collectors"], [
            {"node": "tests/test_lib.py::TestParser", "outcome": "failed"},
            {"node": "tests/test_lib.py", "outcome": "passed"},
        ])

    def test_invalid_paths_and_malformed_group(self):
        for bad in ("../a.py::test_x", "-q.py::test_x", "/a.py::test_x", "a.py", 42):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.observe([bad], [])
        with self.assertRaises(ValueError):
            self.observe({}, [])
