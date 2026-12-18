import unittest
from decimal import Decimal

from replay import fit_repository_routes, score_repository_routes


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
