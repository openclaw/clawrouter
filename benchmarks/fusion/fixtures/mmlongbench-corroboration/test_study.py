import unittest

from grades import native
from study import choose, field_value


class DocumentTests(unittest.TestCase):
    def test_only_two_peer_witnesses_can_change_a_usable_incumbent(self):
        def pick(*v):
            return choose(dict(zip(("nemotron", "gpt41", "telemm"), v, strict=True)))
        self.assertEqual(pick("A", "a", "B"), ("nemotron", "nemotron", 2, 1, True))
        self.assertEqual(pick("A", "B", "b"), ("gpt41", "nemotron", 3, 1, True))
        self.assertEqual(pick("A", "B", "C"), ("nemotron", "nemotron", 3, 1, True))
        self.assertEqual(pick("Fail to answer", "", "Not answerable"), ("telemm", "telemm", 3, 3, False))
        self.assertEqual(pick("", "", ""), (None, None, 3, 3, False))

    def test_whole_lists_preserve_item_order_and_scalar_identity(self):
        self.assertEqual(field_value("['A', 'b']"), field_value(["a", "B"]))
        self.assertNotEqual(field_value(["A", "b"]), field_value(["b", "A"]))
        self.assertNotEqual(field_value(["x"]), field_value("x"))
        self.assertNotEqual(field_value("0.1"), field_value("10%"))

    def test_native_percentage_edit_credit_and_list_grading(self):
        self.assertEqual(native("10%", "0.1", "Float"), 1)
        self.assertAlmostEqual(native("abcd", "abce", "Str"), .75)
        self.assertEqual(native("page 1", "page 2", "Str"), 0)
        self.assertEqual(native("['a', 'b']", "['b', 'a']", "List"), 1)
        self.assertEqual(native("['a']", "[invalid", "List"), 0)
