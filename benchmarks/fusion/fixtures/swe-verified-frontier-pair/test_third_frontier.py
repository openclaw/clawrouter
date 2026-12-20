import json
from pathlib import Path
import tempfile
import unittest

from third_frontier import FIELDS, STATUS_FILE, read_status, score_third, verify_reports


def status(resolved, applied=True):
    return dict(zip(FIELDS, [False, True, applied, resolved], strict=True))


class ThirdFrontierTests(unittest.TestCase):
    def test_incremental_ceiling_and_observable_fallback_are_distinct(self):
        tasks = ["a__repo-1", "a__repo-2", "a__repo-3"]
        pair = {m: {t: {"resolved": n == 0} for n, t in enumerate(tasks)} for m in ("opus", "gpt")}
        third = dict(zip(tasks, [status(False, False), status(True), status(False)], strict=True))
        result = score_third(pair, third)
        self.assertEqual((result["pairOracle"], result["tripleOracle"], result["thirdOnly"]), (1, 2, 1))
        self.assertEqual((result["codexFallbackCount"], result["codexToOpusDelta"]), (1, 1))

    def test_a_single_held_out_task_cannot_choose_its_own_winner(self):
        pair = {m: {"x__repo-9": {"resolved": False}} for m in ("opus", "gpt")}
        result = score_third(pair, {"x__repo-9": status(True)})
        self.assertEqual(result["repositoryTriple"], {"passed": 0, "choices": {"opus": 1}})
        self.assertEqual(result["tripleOracle"], 1)

    def test_snapshot_coverage_and_report_booleans(self):
        tasks = [line.split(",")[0] for line in STATUS_FILE.read_text().splitlines()[1:]]
        rows = read_status(STATUS_FILE, tasks)
        self.assertEqual((len(rows), sum(r["resolved"] for r in rows.values())), (500, 364))
        self.assertTrue(all(r["patch_exists"] and r["patch_successfully_applied"] and not r["patch_is_None"]
                            for r in rows.values()))
        with self.assertRaises(ValueError):
            read_status(STATUS_FILE, tasks[:-1])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / tasks[0]).mkdir()
            target = root / tasks[0] / "report.json"
            row = rows[tasks[0]]
            target.write_text(json.dumps(row))
            verify_reports({tasks[0]: row}, root)
            target.write_text(json.dumps({**row, "resolved": int(row["resolved"])}))
            with self.assertRaises(ValueError):
                verify_reports({tasks[0]: row}, root)


if __name__ == "__main__":
    unittest.main()
