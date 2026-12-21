from itertools import product
import unittest

from judge_replay import choose


class ServiceJudgeTests(unittest.TestCase):
    def test_short_circuit_and_unjudged_fallback_match_exhaustive_verdicts(self):
        for verdicts in product((False, True), repeat=8):
            pairs = list(zip(verdicts[::2], verdicts[1::2]))
            for policy in ("self", "external", "both", "either"):
                for order in ((0, 1, 2, 3), (3, 1, 2, 0)):
                    calls = []
                    def judge(j, i):
                        calls.append((j, i))
                        return pairs[i][j]
                    decision, reads = choose(order, policy, judge)
                    gates = {"self": lambda a, b: a, "external": lambda a, b: b,
                             "both": lambda a, b: a and b, "either": lambda a, b: a or b}
                    expected = next((i for i in order[:-1] if gates[policy](*pairs[i])), order[-1])
                    self.assertEqual((decision, reads), (expected, order.index(expected) + 1))
                    expected_calls = []
                    for i in order[:min(reads, 3)]:
                        if policy != "external":
                            expected_calls.append((0, i))
                        if (policy == "external" or (policy == "both" and pairs[i][0])
                                or (policy == "either" and not pairs[i][0])):
                            expected_calls.append((1, i))
                    self.assertEqual(calls, expected_calls)
