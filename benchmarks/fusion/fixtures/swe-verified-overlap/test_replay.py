import unittest
from decimal import Decimal
from fractions import Fraction

from replay import effort_comparison, effort_rank, fit_repository_routes, score_effort, score_repository_routes


class EffortSelectionTest(unittest.TestCase):
    def test_pays_for_every_admitted_attempt_and_keeps_ties(self):
        counts = {name: list(range(1, 21)) for name in ("opus", "gpt")}
        cases = [(16, 11, False, True), (17, 17, True, False), (15, 1, False, True),
                 (20, 14, True, False), (16, 12, False, True)]
        models = {"opus": {}, "gpt": {}}
        for i, (first, second, opus_pass, gpt_pass) in enumerate(cases):
            models["opus"][i] = {"api_calls": first, "resolved": opus_pass, "cost": Decimal("1.1")}
            models["gpt"][i] = {"api_calls": second, "resolved": gpt_pass, "cost": Decimal("0.7")}
        result = effort_comparison(models, range(5), counts)
        self.assertEqual(result["gated"], {"total": 5, "resolved": 2, "escalated": 4,
                                          "switches": 2, "rescued": 1, "regressed": 1, "cost": Decimal("8.3")})
        self.assertEqual(result["replaceOnEscalation"], {"total": 5, "resolved": 2, "escalated": 4,
                         "switches": 4, "rescued": 2, "regressed": 2, "cost": Decimal("8.3")})
        self.assertEqual(result["alwaysCallBoth"], {"total": 5, "resolved": 3, "escalated": 5,
                         "switches": 3, "rescued": 2, "regressed": 1, "cost": Decimal("9")})
        del models["gpt"][2]
        self.assertEqual(score_effort(models, [2], counts)["cost"], Decimal("1.1"))

    def test_rank_includes_all_equal_counts(self):
        self.assertEqual(effort_rank([1, 2, 2, 4], 2), Fraction(3, 4))
        self.assertEqual(effort_rank([1, 2, 2, 4], 0), 0)


class RepositoryRouteTest(unittest.TestCase):
    def test_routes_only_qualified_repositories_and_pays_for_one_attempt(self):
        models = {"gpt": {}, "opus": {}}

        def add(repo, count, gpt_wins, opus_wins, gpt_cost):
            for i in range(count):
                issue = f"{repo}-{i}"
                models["gpt"][issue] = {"resolved": i < gpt_wins, "cost": Decimal(gpt_cost)}
                models["opus"][issue] = {"resolved": gpt_wins <= i < gpt_wins + opus_wins, "cost": Decimal(2)}

        add("owner__project-a", 8, 3, 1, 1)
        add("too-small", 7, 4, 0, 1)
        add("few-disagreements", 8, 3, 0, 1)
        add("tied", 8, 2, 2, 1)
        add("expensive", 8, 3, 1, 2)
        routes = fit_repository_routes(models, list(models["gpt"]))
        self.assertEqual(routes, ["owner__project-a"])
        result = score_repository_routes(models, routes, ["owner__project-a-0", "owner__project-a-3", "tied-2"])
        self.assertEqual(result, {"total": 3, "resolved": 2, "switches": 2, "rescued": 1,
                                  "regressed": 1, "cost": Decimal(4)})


if __name__ == "__main__":
    unittest.main()
