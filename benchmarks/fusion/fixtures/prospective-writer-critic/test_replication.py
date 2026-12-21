import unittest

import run


class ProtocolTests(unittest.TestCase):
    def test_guard_rejects_swapping_a_success_for_a_different_one(self):
        one = {
            "inputs": [[0], [1]],
            "expected": [{"value": 0}, {"value": 1}],
            "format": "esm",
        }
        checks = {"public": one, "feedback": one}
        self.assertFalse(
            run.guard(
                "indent-string", "export default x=>0", "export default x=>1", checks
            )
        )
        self.assertTrue(
            run.guard(
                "indent-string", "export default x=>0", "export default x=>x", checks
            )
        )
        self.assertFalse(
            run.guard("indent-string", "export default x=>0", None, checks)
        )

    def test_fourth_request_only_discloses_counts(self):
        g = {"passed": 1, "total": 2, "first_failure": "private fixture"}
        req = run.last_request(run.JUDGE, "parse-ms", "export default x=>x;", g, g)
        self.assertNotIn("private fixture", req["messages"][0]["content"])
        self.assertIn("1/2 public", req["messages"][0]["content"])

    def test_no_applicable_patch_starts_from_original(self):
        source = "export default x=>x;"
        check = {"inputs": [[3]], "expected": [{"value": 3}], "format": "esm"}
        self.assertEqual(
            run.starting_file(source, None, None, "indent-string", check),
            ("parent", source),
        )
