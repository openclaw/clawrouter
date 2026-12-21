import unittest

from draft_selection import choose


class DraftSelectionTests(unittest.TestCase):
    def test_rank_uses_execution_then_total_passes_then_qwen(self):
        def check(executable, passed):
            return {"executable": executable, "passed": passed, "total": 3}

        self.assertEqual(
            choose({"llama": check(True, 0), "qwen": check(False, 0)}), "llama"
        )
        self.assertEqual(
            choose({"qwen": check(True, 0), "llama": check(True, 1)}), "llama"
        )
        for success in (True, False):
            self.assertEqual(
                choose({"llama": check(success, 0), "qwen": check(success, 0)}), "qwen"
            )
