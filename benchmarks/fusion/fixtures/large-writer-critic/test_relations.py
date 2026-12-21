import unittest

from relations import check_relations, holds, relations


class RelationTests(unittest.TestCase):
    def test_canonical_equivalence_preserves_case_distinctions(self):
        r = ("canonical", ["É"], ["E\u0301"])
        self.assertTrue(holds(r, {"value": "É"}, {"value": "E\u0301"}))
        self.assertFalse(holds(r, {"value": "é"}, {"value": "E\u0301"}))
        self.assertFalse(holds(r, {"undefined": True}, {"undefined": True}))

    def test_negation_requires_a_numeric_nonzero_witness(self):
        rule = ("negation", ["43.75m"], ["-43.75m"])
        for x in (False, 0, "1"):
            self.assertFalse(holds(rule, {"value": x}, {"value": -1}))
        self.assertTrue(holds(rule, {"value": 2.0}, {"value": -2}))

    def test_scientific_suffix_and_unit_side_of_boundary(self):
        rule = ("suffix", ["-1.0200"], ["-1.0200e-30"])
        self.assertTrue(holds(rule, {"value": "-1.02"}, {"value": "-1.02e-30"}))
        self.assertFalse(holds(rule, {"value": "-1.02"}, {"value": "-1.02e-3"}))
        self.assertFalse(
            holds(("different", [], []), {"value": "1 MB"}, {"value": "1 MB"})
        )
        self.assertTrue(holds(("equal", [], []), {"value": "1 MB"}, {"value": "1 MB"}))
        for task in ("bytes", "camel", "trim", "ms"):
            self.assertEqual(
                check_relations(task, None),
                {"passed": 0, "total": len(relations(task))},
            )
