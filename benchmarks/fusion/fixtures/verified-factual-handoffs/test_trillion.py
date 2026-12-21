import unittest
from unittest.mock import Mock, call

from trillion import CHECK, FIRST, FLAGSHIP, choose


class TrillionRoutingTests(unittest.TestCase):
    def test_dispatches_only_models_that_can_still_change_the_route(self):
        cases = [
            (("Paris.", "Paris is the answer."), [FIRST, CHECK], FIRST),
            (("Paris.", "Not Paris."), [FIRST, CHECK, FLAGSHIP], FLAGSHIP),
            (("Paris.", None), [FIRST, CHECK, FLAGSHIP], FLAGSHIP),
            ((None, "Paris."), [FIRST, FLAGSHIP], FLAGSHIP),
            (("I don't know.", "Paris."), [FIRST, FLAGSHIP], FLAGSHIP),
        ]
        for (a, b), expected_calls, selected in cases:
            with self.subTest(a=a, b=b):
                ask = Mock(
                    side_effect={FIRST: a, CHECK: b, FLAGSHIP: "Rome."}.__getitem__
                )
                self.assertEqual(choose("corroborated", ask), selected)
                self.assertEqual(
                    ask.call_args_list, [call(model) for model in expected_calls]
                )

    def test_short_control_skips_witness_and_fixed_models_use_one_call(self):
        for policy, answer in [(m, m) for m in (FIRST, CHECK, FLAGSHIP)] + [
            ("short", FIRST)
        ]:
            ask = Mock(return_value="Madrid.")
            self.assertEqual(choose(policy, ask), answer)
            ask.assert_called_once_with(answer)
