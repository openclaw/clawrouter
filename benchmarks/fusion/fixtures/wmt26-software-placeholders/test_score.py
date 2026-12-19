import unittest
from score import score


def case(k, first, peer, screens, repair=False):
    return dict(id=k, source=k, doc="d", lang="x", first_ok=first, peer_ok=peer, requested=not first,
                switched=not first and peer, repairable=repair, repaired_is_peer=False, screens=screens,
                first_render="pass" if first else "invalid", peer_render="pass" if peer else "invalid")


class ScoringTests(unittest.TestCase):
    def test_calls_include_rejected_peer_and_human_means_weight_items_equally(self):
        rows = [case("a", False, True, [[5, 25], [30, 50]], True), case("b", False, False, [[5, 0]]),
                case("c", True, False, [[100, 0]]), case("d", False, True, [[15, 5]])]
        out = score(rows, {"covered_eligible": 4, "covered": 12})
        self.assertEqual((out["selected_pass"], out["calls_on_eligible"], out["calls_on_all_covered"]), (3, 7, 15))
        self.assertEqual(out["random_probe_expected_pass"], 2.5)
        self.assertEqual(out["repair_then_probe_calls"], 6)
        self.assertEqual(out["human"]["mean_change_on_switches"], 5)
        self.assertEqual(out["human"]["mean_routed_minus_first_all_matched"], 2.5)
        self.assertEqual(out["human"]["mean_peer_minus_first_all_matched"], -23.75)

    def test_no_rated_switch_is_distinct_from_zero_gain(self):
        result = score([case("a", False, True, [])], {"covered_eligible": 1, "covered": 1})
        self.assertIsNone(result["human"]["mean_change_on_switches"])
        self.assertIsNone(result["human"]["mean_routed_minus_first_all_matched"])
