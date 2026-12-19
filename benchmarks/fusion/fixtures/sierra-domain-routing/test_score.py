import csv
from pathlib import Path
import unittest

from build_transfer import trial_vectors
from score import cost_matched_fraction, fit, mixture, split


class DomainReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with Path(__file__).with_name("tasks.csv").open(newline="") as stream:
            cls.rows = list(csv.DictReader(stream))

    def test_task_split_keeps_trials_together(self):
        training, evaluation = split(self.rows, "split_key")
        self.assertEqual((len(training), len(evaluation)), (139, 139))
        self.assertTrue({r["split_key"] for r in training}.isdisjoint(r["split_key"] for r in evaluation))
        default, policy = fit(training)
        self.assertEqual(default, "gpt")
        self.assertEqual(policy, {"airline": "opus", "retail": "gpt", "telecom": "opus"})

    def test_new_scenario_split_has_no_shared_scenario(self):
        training, evaluation = split(self.rows, "scenario_key")
        self.assertEqual((len(training), len(evaluation)), (130, 148))
        self.assertTrue({r["scenario_key"] for r in training}.isdisjoint(r["scenario_key"] for r in evaluation))

    def test_blind_mixture_matches_cost_without_using_success_labels(self):
        costs = {"opus": 3, "gpt": 1, "domain_policy": 1.5}
        share = cost_matched_fraction(costs, "gpt")
        self.assertEqual(share, 0.25)
        result = mixture(share, {"opus": 60, "gpt": 40}, costs)
        self.assertEqual((result["expected_successes"], result["expected_agent_cost"]), (45, 1.5))
        self.assertEqual(cost_matched_fraction(dict(costs, domain_policy=0.5), "opus"), 0)
        self.assertEqual(cost_matched_fraction(dict(costs, gpt=3), "opus"), 1)

    def test_missing_costs_and_rewards_remain_missing_in_transfer_table(self):
        trials = [{"task_id": "example", "trial": i, "termination_reason": "user_stop",
                   "reward": 1, "agent_cost": 0.1} for i in range(4)]
        trials[3].update(termination_reason="infrastructure_error", reward=None, agent_cost=None)
        self.assertEqual(list(trial_vectors({"simulation_index": trials}, {"example": {}}, priced=True)),
                         [("example", "111x", "")])
        trials[3]["agent_cost"] = 0
        with self.assertRaises(ValueError):
            list(trial_vectors({"simulation_index": trials}, {"example": {}}, priced=True))

    def test_duplicate_tasks_fail(self):
        with self.assertRaises(ValueError):
            split([self.rows[0], self.rows[0]], "split_key")


if __name__ == "__main__":
    unittest.main()
