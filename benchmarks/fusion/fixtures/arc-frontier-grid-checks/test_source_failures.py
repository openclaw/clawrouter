import unittest

from source_failures import evidence, recover_rows


class SourceFailures(unittest.TestCase):
    def test_recovery_only_accepts_a_complete_single_board_of_json_rows(self):
        self.assertEqual(recover_rows([None], "\n[1, 2]\n\n[3, 4]"), [[1, 2], [3, 4]])
        for raw in (
            "Here's the answer:\n[1]",
            "[1, 2]\n[3]",
            "[1]\n[true]",
            "[1]\n[10]",
            "[[1]]",
            "",
            "\n".join(["[0]"] * 31),
        ):
            self.assertIsNone(recover_rows([None], raw))
        self.assertIsNone(recover_rows([None, None], "[1]\n[2]"))
        self.assertIsNone(recover_rows([[[3]]], "[1]\n[2]"))

    def test_collector_errors_and_empty_replies_are_distinct(self):
        error = "Generation failed: RetryError[JSONDecodeError]"
        self.assertEqual(evidence([None], error, [0, 0], 0), ("collector_error", None))
        self.assertEqual(
            evidence([None], " ", [42, 0], 1), ("empty_no_output_tokens", None)
        )
        self.assertEqual(evidence([None], "no grid", [42, 3], 1), ("response", None))
        with self.assertRaises(ValueError):
            evidence([None], error, [4, 0], 0)
