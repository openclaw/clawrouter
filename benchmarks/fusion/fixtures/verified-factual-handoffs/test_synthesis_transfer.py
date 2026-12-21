import unittest

from calibrated import digest
from synthesize import extract_short_answer, select_cohort


class SynthesisTransferTests(unittest.TestCase):
    def test_transfer_must_be_exact_complement_of_discovery(self):
        ordered = [({"problem": f"Question {i}"}, {}) for i in range(202)]
        discovery = select_cohort(ordered, None)
        pins = [digest(o["problem"]).hex() for o, _ in discovery]
        self.assertEqual(discovery, ordered[:64])
        self.assertEqual(select_cohort(ordered, pins), ordered[64:])
        for wrong in (
            ordered[:-1],
            ordered[:-1] + [ordered[0]],
            [ordered[1], ordered[0], *ordered[2:]],
        ):
            with self.assertRaises(ValueError):
                select_cohort(wrong, pins)

    def test_mechanical_extractor_preserves_ambiguous_bold_text(self):
        self.assertEqual(extract_short_answer("I chose **Peru**.\n**PERU**"), "Peru")
        self.assertEqual(extract_short_answer("**Peru** or **Chile**\nLima"), "Lima")
        answer = "word " * 14
        self.assertEqual(extract_short_answer(answer), answer)
