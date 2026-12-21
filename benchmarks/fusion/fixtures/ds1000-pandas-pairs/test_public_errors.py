import unittest

from public_errors import ANCHOR, fit, measure, score


def case(ident, category, anchor_held, peer_held, time):
    anchor = {
        "full": False,
        "held": [anchor_held],
        "prompt_tokens": 8,
        "output_tokens": 3,
        "elapsed_ns": 10,
    }
    peer = {**anchor, "full": peer_held, "held": [peer_held], "elapsed_ns": time}
    row = {"id": ident, "scores": {ANCHOR: anchor, "peer": peer}}
    plans = {
        f: {"choice": "peer", "reads": [ANCHOR, "peer"]} for f in ("llama", "qwen")
    }
    return row, category, plans


class GateTests(unittest.TestCase):
    def test_fit_requires_positive_net_and_handles_unseen_categories(self):
        train = [
            case(1, "syntax", False, True, 6),
            case(2, "exception", True, False, 2),
            case(3, "exception", False, True, 4),
        ]
        gate = fit(train)["dispatch"]
        self.assertEqual(gate, ["syntax"])
        report = measure([case(4, "assertion", False, True, 2)], gate)
        self.assertEqual((report["calls"], report["held"]), (1, 0))

    def test_call_and_time_matched_controls_have_different_expected_quality(self):
        rows = [
            case(1, "syntax", False, True, 2),
            case(2, "assertion", False, False, 8),
        ]
        r = score(rows, {"syntax"})
        self.assertEqual(
            (
                r["selected"]["held"],
                r["selected"]["calls"],
                r["selected"]["elapsed_ns"],
            ),
            (1, 3, 22),
        )
        self.assertEqual(
            (r["uniformSameCalls"]["held"], r["uniformSameCalls"]["calls"]), (0.5, 3)
        )
        self.assertEqual(
            (r["uniformSameTime"]["held"], r["uniformSameTime"]["elapsed_ns"]),
            (0.2, 22),
        )


if __name__ == "__main__":
    unittest.main()
