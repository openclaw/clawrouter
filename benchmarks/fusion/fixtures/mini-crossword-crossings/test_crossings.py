import itertools
import unittest

from crossings import BLANK, board_ballot, combine, entries, grade, word_support


class CrossingTests(unittest.TestCase):
    def test_complementary_entries_form_a_complete_grid(self):
        rows = ["ABCDE", "FGHIJ", "KLMNO", "PQRST", "UVWXY"]
        words = entries(rows)
        left = [[word] if i % 2 else [] for i, word in enumerate(words)]
        right = [[] if i % 2 else [word] for i, word in enumerate(words)]
        self.assertNotEqual(combine([left]), rows)
        self.assertNotEqual(combine([right]), rows)
        self.assertEqual(grade(combine([left, right]), rows), {"grids": 1, "words": 10, "letters": 25})

    def test_missing_guesses_and_duplicate_ranks(self):
        ballot = [[None, "APPLE", "APPLE"], *([[]] * 9)]
        self.assertEqual(word_support([ballot])[0], {"APPLE": 2})
        self.assertEqual(combine([ballot]), ["APPLE", *([BLANK] * 4)])
        self.assertEqual(combine([]), [BLANK] * 5)
        with self.assertRaises(ValueError):
            word_support([[["APPLE", "BERRY", "MELON", "LEMON"], *([[]] * 9)]])

    def test_support_breaks_a_crossing_tie(self):
        left = board_ballot(["AAAAA"] * 5)
        right = board_ballot(["BBBBB"] * 5)
        self.assertEqual(combine([left, right]), ["AAAAA"] * 5)
        for ballots in itertools.permutations([left, right, right]):
            self.assertEqual(combine(ballots), ["BBBBB"] * 5)

    def test_conflict_uses_the_more_supported_direction(self):
        rows = ["AAAAA", "BBBBB", "CCCCC", "DDDDD", "EEEEE"]
        ballot = board_ballot(rows)
        ballot[0] = ["XXXXX"]
        self.assertEqual(combine([ballot]), rows)



class ArchiveTests(unittest.TestCase):
    def test_failed_or_partial_responses_keep_slots_and_ranks(self):
        from replay import normalize
        self.assertEqual(normalize('{"rows":["abcde","bad"]}', "stop", "direct"), ["ABCDE", *["_____"] * 4])
        self.assertEqual(normalize('{"rows":["ABCDE"]}', "length", "direct"), ["_____"] * 5)
        self.assertEqual(normalize('{"candidates":[["bad","valid","A-B-C"]] }', "stop", "Ah"),
                         [[None, "VALID", None], [], [], [], []])
        self.assertEqual(normalize("malformed", "stop", "Ah"), [[] for _ in range(5)])

    def test_archived_grid_parser_preserves_incomplete_rows(self):
        from replay import historic_board
        self.assertEqual(historic_board("draft\nOutput:\nA B C D\nE F G H I J"), ["ABCD_", "EFGHI", "_____", "_____", "_____"])


class TransferTests(unittest.TestCase):
    def test_exact_sign_test_excludes_ties_and_is_two_sided(self):
        from transfer import sign_test
        self.assertEqual(sign_test(0, 0), 1)
        self.assertEqual(sign_test(5, 0), 0.0625)
        self.assertEqual(sign_test(0, 5), 0.0625)
        self.assertEqual(sign_test(2, 2), 1)


if __name__ == "__main__":
    unittest.main()
