import unittest

from fallback_control import evaluate, sign_probability
from judge import code_for_case
from replay import cohort, route, summary


def outcome(public, held):
    return {"public": public, "held": held, "full": public and all(held)}


class PairsTest(unittest.TestCase):
    def test_transfer_excludes_unmatched_siblings_of_a_groupby_origin(self):
        def item(prompt, origin, count=2):
            return {
                "prompt": prompt,
                "metadata": {
                    "library": "Pandas",
                    "test_case_cnt": count,
                    "perturbation_origin_id": origin,
                },
            }

        source = [
            item("GROUP-BY", 8),
            item("unrelated prompt", 8),
            item("join", 9),
            item("join", 10, 1),
        ]
        self.assertEqual(cohort(source, "groupby"), [source[0]])
        self.assertEqual(cohort(source, "origin-transfer"), [source[2]])

    def test_only_the_case_iterator_is_replaced(self):
        ctx = """def test_execution(solution):
    for i in range(2):
        solution.append((i, list(range(2))))
"""
        for index, expected in ((None, [(0, [0, 1]), (1, [0, 1])]), (1, [(1, [0, 1])])):
            namespace = {}
            exec(code_for_case(ctx, index, 2), namespace)  # noqa: S102 -- local synthetic fixture
            seen = []
            namespace["test_execution"](seen)
            self.assertEqual(seen, expected)
        with self.assertRaises(ValueError):
            code_for_case(ctx, 1, 3)
        with self.assertRaises(ValueError):
            code_for_case(ctx, 2, 2)

    def test_deployed_selector_uses_only_first_case(self):
        rows = [
            {
                "id": 1,
                "origin": 11,
                "scores": {
                    "4o": outcome(False, [False]),
                    "turbo": outcome(True, [True]),
                },
            },
            {
                "id": 2,
                "origin": 11,
                "scores": {
                    "4o": outcome(True, [False]),
                    "turbo": outcome(True, [True]),
                },
            },
            {
                "id": 3,
                "origin": 12,
                "scores": {
                    "4o": outcome(False, [True, True]),
                    "turbo": outcome(False, [False, False]),
                },
            },
        ]
        plans = route(rows)
        self.assertEqual(
            plans["1"]["4o"], {"reads": ["4o", "turbo"], "choice": "turbo"}
        )
        self.assertEqual(plans["2"]["4o"], {"reads": ["4o"], "choice": "4o"})
        self.assertEqual(plans["3"]["4o"], {"reads": ["4o", "turbo"], "choice": "4o"})
        report = summary(rows)
        routed = report["policies"]["4o/turbo"]
        self.assertEqual(
            (
                routed["reads"],
                routed["held_tasks"],
                routed["held_cases"],
                routed["full_tasks"],
            ),
            (5, 2, 3, 1),
        )
        self.assertEqual(
            (routed["wins"], routed["losses"], routed["origin_balanced_delta_pp"]),
            (1, 0, 25.0),
        )
        self.assertEqual(report["pair_held_ceiling"], 3)
        control = evaluate({"rows": rows, **report})
        self.assertEqual(
            (
                control["reads"],
                control["held_tasks"],
                control["guard_rescues_vs_unconditional"],
            ),
            (5, 1, 1),
        )
        self.assertEqual(sign_probability(5, 0), 0.0625)
        self.assertEqual(sign_probability(0, 0), 1)


if __name__ == "__main__":
    unittest.main()
