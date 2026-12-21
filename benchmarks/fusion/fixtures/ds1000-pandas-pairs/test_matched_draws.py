import unittest
from pathlib import Path
from unittest.mock import patch

from matched_report import grade_study, policies, summarize


def result(public, held, *, available=True, tokens=3):
    return {
        "public": public,
        "held": [held],
        "full": public and held,
        "available": available,
        "prompt_tokens": 5,
        "output_tokens": tokens,
        "elapsed_ns": 17,
    }


def task(i, q, q2, l, l2):
    return {
        "id": i,
        "scores": {
            "qwen/first": q,
            "qwen/second": q2,
            "llama/first": l,
            "llama/second": l2,
        },
    }


class MatchedTests(unittest.TestCase):
    def test_grading_requires_a_sealed_offline_replay(self):
        cache = Path("cache")
        with (
            patch(
                "matched_report.acquire", side_effect=ValueError("invalid seal")
            ) as replay,
            self.assertRaisesRegex(ValueError, "invalid seal"),
        ):
            grade_study(cache, "initial")
        replay.assert_called_once_with(cache, "initial", "replay")

    def test_exact_dispatch_cost_and_rescue_against_same_family(self):
        rows = [
            task(
                3,
                result(False, False),
                result(False, False),
                result(True, True),
                result(True, True, tokens=8),
            ),
            task(
                4,
                result(True, False),
                result(True, True),
                result(False, False),
                result(True, True, tokens=8),
            ),
        ]
        report = summarize(rows)
        same, peer = (report["policies"][n] for n in ("qwen/qwen", "qwen/llama"))
        self.assertEqual((same["calls"], peer["calls"]), (3, 3))
        self.assertEqual((same["held_tasks"], peer["held_tasks"]), (0, 1))
        self.assertEqual((same["output_tokens"], peer["output_tokens"]), (9, 14))
        self.assertEqual(
            report["paired"]["qwen"],
            {
                "mixed_wins": [3],
                "mixed_losses": [],
                "held_pair_ceilings": {"qwen": 1, "llama": 2},
            },
        )
        self.assertEqual(peer["public_pass_held_fail"], 1)

    def test_unavailable_alternate_is_charged_and_hidden_grades_never_route(self):
        row = task(
            11,
            result(False, True),
            result(False, False, available=False),
            result(True, False),
            result(False, False, available=False),
        )
        plan = policies([row])
        self.assertEqual(
            plan["qwen/llama"]["11"],
            {"choice": "qwen/first", "reads": ["qwen/first", "llama/second"]},
        )
        self.assertEqual(plan["llama/qwen"]["11"]["reads"], ["llama/first"])
        for s in row["scores"].values():
            s["held"] = [not s["held"][0]]
        self.assertEqual(policies([row]), plan)


if __name__ == "__main__":
    unittest.main()
