import unittest
from unittest.mock import patch

from cases import execute_cases
from tick_feedback import requests_for
from tick_report import transfer_inputs


class GridTest(unittest.TestCase):
    def test_84_unique_inputs_cover_both_directions_and_all_counts(self):
        xs = list(map(tuple, transfer_inputs()))
        self.assertEqual(len(xs), 84)
        self.assertEqual(len(set(xs)), len(xs))
        self.assertTrue(all((hi, lo, n) in xs for lo, hi, n in xs))
        self.assertEqual({n for _, _, n in xs}, {0.25, 0.5, 0.75, 1, 1.25, 2, 7})

    def test_one_over_budget_case_preserves_other_observations(self):
        def run(module, batch, kind):
            return None if [2] in batch else [{"value": item[0]} for item in batch]

        with patch("cases.execute", side_effect=run):
            self.assertEqual(
                execute_cases("source", [[1], [2], [3]]),
                [{"value": 1}, None, {"value": 3}],
            )

    def test_editors_only_differ_by_model_for_each_start(self):
        sources = {"parent": "base module", "llama": "draft A", "qwen": "draft B"}
        with (
            patch("tick_feedback.starting_modules", return_value=sources),
            patch(
                "tick_feedback.observations",
                side_effect=lambda code: [{"probe": "public", "observed": len(code)}],
            ),
        ):
            jobs = requests_for(None)
        for start, code in sources.items():
            left, right = [jobs[f"ticks/{start}/{name}"] for name in ("llama", "qwen")]
            self.assertNotEqual(left["model"], right["model"])
            self.assertEqual({**left, "model": right["model"]}, right)
            self.assertTrue(left["messages"][0]["content"].endswith(code))
