import unittest

from subtest_overlap import observe, summarize


class TestSubtestOverlap(unittest.TestCase):
    def test_exact_registry_and_incomplete_reports(self):
        expected = {"fix": {"x", "y"}, "keep": {"p"}}
        report = {"resolved": False, "patch_successfully_applied": True, "tests_status": {
            "FAIL_TO_PASS": {"success": ["x"], "failure": ["y"]},
            "PASS_TO_PASS": {"success": ["p"], "failure": []},
        }}
        self.assertEqual(observe({"issue": report}, "issue", expected),
                         ("qualified", {"fix": {"x"}, "keep": {"p"}}))
        report["tests_status"]["FAIL_TO_PASS"]["failure"] = ["x", "y"]
        self.assertEqual(observe(report, "issue", expected)[0], "registry_mismatch")
        report["tests_status"]["FAIL_TO_PASS"]["failure"] = []
        self.assertEqual(observe(report, "issue", expected)[0], "registry_mismatch")

    def test_coverage_requires_preservation_and_retains_unknowns(self):
        one = dict(issue="a", opus_status="qualified", gpt_status="qualified",
                   fix_both=0, fix_opus_only=1, fix_gpt_only=1, fix_neither=0,
                   keep_both=2, keep_opus_only=0, keep_gpt_only=0, keep_neither=1)
        two = dict(one, issue="b", keep_neither=0)
        unknown = {"issue": "c", "opus_status": "missing_report", "gpt_status": "qualified"}
        result = summarize([one, two, unknown])
        self.assertEqual(result["jointly_unresolved"], 3)
        self.assertEqual(result["each_adds_fix_tests"], 2)
        self.assertEqual(result["all_fix_tests_in_union"], 2)
        self.assertEqual(result["all_required_tests_in_union"], ["b"])
        self.assertEqual(result["unknown"], 1)
