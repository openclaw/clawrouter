import itertools
import unittest

from replay import SLOTS, canonical_vote, diagnostic_label, policies


class ReplayTests(unittest.TestCase):
    def test_every_opaque_relabel_preserves_decisions_and_call_counts(self):
        def swap(v):
            return None if v is None else 1 - v
        for q, r, n, local in itertools.product((0, 1, None), repeat=4):
            for rank in ((None,) if n is None else (1, 2, 3, 4, 5, 6)):
                results = policies(q, r, n, rank, local)
                flipped = policies(swap(q), swap(r), swap(n), rank, swap(local))
                self.assertEqual({k: (swap(v), c) for k, (v, c) in results.items()}, flipped)

    def test_presentation_order_independent_of_candidate_id(self):
        for slots in SLOTS:
            for gold in (0, 1):
                for position in (0, 1):
                    self.assertEqual(canonical_vote(slots[position], slots[position], slots, gold), gold)
                    self.assertEqual(canonical_vote(slots[position], slots[1-position], slots, gold), 1-gold)
                    self.assertIsNone(canonical_vote(slots[position], None, slots, gold))

    def test_only_one_explicit_final_field_is_eligible_for_the_diagnostic(self):
        self.assertEqual(diagnostic_label('{"rationale": "bad "quote"",\n"chosen action": "Action2"}'), "Action2")
        for text in ['"chosen action": "Action1" then maybe Action2', '{"chosen action":"Action1","extra":0}',
                     '{"chosen action":"Action1","chosen action":"Action2"}', '{"chosen action":"Action3"}']:
            self.assertIsNone(diagnostic_label(text))


if __name__ == "__main__":
    unittest.main()
