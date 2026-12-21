import unittest

from retrieved_answers import grade


class RetrievedAnswerTests(unittest.TestCase):
    def test_distinct_entities_require_source_match_alias_and_copy(self):
        row = [
            {
                "aid": "1",
                "answer_text": "North",
                "aliases": ["Nord"],
                "proof": [
                    {"proof_text": "North section."},
                    {"proof_text": "Nord section."},
                ],
            },
            {
                "aid": "2",
                "answer_text": "Lake",
                "aliases": [],
                "proof": [{"proof_text": "The island."}],
            },
        ]
        docs = {
            "A": "North section.",
            "B": "Nord section.",
            "C": "Lake and North for tourists.",
            "D": "The island.",
        }
        hits, unknown, bad = grade(
            '{"A":"North","B":"Nord","C":"Lake","D":"Lake","X":null}', docs, row
        )
        self.assertEqual(set(hits), {"1"})
        self.assertEqual(len(hits["1"]), 2)
        self.assertEqual((unknown, bad), (3, False))
        self.assertEqual(grade('{"A":"North","A":null}', docs, row), ({}, 1, True))
