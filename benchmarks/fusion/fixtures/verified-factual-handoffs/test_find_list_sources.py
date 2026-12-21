import unittest
from unittest.mock import patch

from find_list_sources import (
    PassageIndex,
    missing_names,
    one_edit,
    repair_query,
    search,
)


class NameSearchTests(unittest.TestCase):
    def test_edits_include_transposition_and_reject_distant_tokens(self):
        for left, right in [
            ("khana", "khan"),
            ("khan", "khana"),
            ("lake", "lace"),
            ("lake", "lkae"),
        ]:
            self.assertTrue(one_edit(left, right))
        for pair in [("same", "same"), ("south", "north"), ("east", "west")]:
            self.assertFalse(one_edit(*pair))

    def test_unambiguous_neighbour_keeps_original_question_and_caller_ids(self):
        q = "Which film did Robin Smitth write?"
        result = search(
            q,
            {
                "studio": "A film by Robin Smith.",
                "duplicate": "A film by Robin Smith.",
                "spare": "A film by Andrew Smitt.",
            },
        )
        self.assertEqual(result["question"], q)
        self.assertEqual(result["search"]["query"], "Which film did Robin smith write?")
        self.assertEqual(next(iter(result["sources"])), "studio")
        self.assertNotIn("duplicate", result["sources"])
        self.assertEqual(result["search"]["usage"]["calls"], 0)

    def test_model_advice_requires_same_anchor_and_indexed_pair(self):
        index = PassageIndex(
            [
                "Robin Smyth plays piano.",
                "Robin Smith writes books.",
                "Alberto Stone directs films.",
            ]
        )
        q = "Which films feature Robin Smiith?"
        missing = missing_names(q, index)
        self.assertEqual(repair_query(q, missing), "Which films feature Robin smith?")
        q = "Which films feature Robin Smaath?"
        missing = missing_names(q, index)
        self.assertEqual(repair_query(q, missing), q)
        self.assertEqual(
            repair_query(q, missing, "films by Robin Smyth"),
            "Which films feature Robin smyth?",
        )
        for other in (
            "Alberto Stone films",
            "Robin Stone films",
            "Robin Smyth and Robin Smith",
        ):
            self.assertEqual(repair_query(q, missing, other), q)

    def test_known_names_and_absent_anchors_do_not_call_a_model(self):
        for q in (
            "Films by Robin Smith?",
            "Films by Smitth?",
            "Films by Robin, Smitth?",
            "Where Smitth?",
        ):
            with patch(
                "find_list_sources.checked_run",
                side_effect=AssertionError("unexpected call"),
            ):
                result = search(
                    q, {"p": "films by Robin Smith"}, rewriter="llama", journal=None
                )
            self.assertEqual(result["search"]["query"], q)

    def test_missing_anchors_and_indexed_alphanumeric_names_cost_no_call(self):
        for q, passage in (
            ("Who reviewed Robin Smitth2?", "Robin Smith reviewed Smitth2."),
            ("Who reviewed Robin Smaath?", "Our town welcomes Robin."),
        ):
            with patch(
                "find_list_sources.checked_run",
                side_effect=AssertionError("unexpected model call"),
            ):
                result = search(q, {"p": passage}, rewriter="llama")
            self.assertEqual(result["search"]["query"], q)

    def test_candidate_and_rewriter_must_use_the_same_side_of_the_same_anchor(self):
        index = PassageIndex(
            ["Robin Smith plays piano.", "Stone Hall is a music venue."]
        )
        q = "Which films feature Robin Smaath Hall?"
        self.assertEqual(repair_query(q, missing_names(q, index), "Robin Stone"), q)

    def test_user_can_enable_lowercase_matching_only_beside_a_rare_anchor(self):
        sources = {str(i): f"a common example {i}" for i in range(105)}
        sources["p"] = "robin smith made the record."
        q = "which records did robin smitth make?"
        self.assertEqual(search(q, sources)["search"]["query"], q)
        self.assertIn(
            "robin smith", search(q, sources, caseless=True)["search"]["query"]
        )
        common = "which common exampple?"
        self.assertEqual(
            search(common, sources, caseless=True)["search"]["query"], common
        )

    def test_canonically_equivalent_names_remain_byte_identical(self):
        for raw in ("René", "Rene\u0301", "Re\u0301ne"):
            q = "Which films feature Robin " + raw + "?"
            self.assertEqual(
                search(
                    q,
                    {
                        "one": "Robin Reno plays piano.",
                        "two": "René and Réne are names.",
                    },
                )["search"]["query"],
                q,
            )

    def test_external_disagreement_preserves_a_name_missing_from_the_corpus(self):
        index = PassageIndex(["Van Galen traveled abroad."])
        q = "What was Van Halen's first album?"
        names = missing_names(q, index)
        self.assertNotEqual(repair_query(q, names), q)
        for external in (
            "Van Halen discography",
            None,
            "first album",
            "Van Halen or Van Galen",
        ):
            self.assertEqual(repair_query(q, names, external, confirm=True), q)
        self.assertIn(
            "Van galen", repair_query(q, names, "Van Galen music", confirm=True)
        )

    def test_confirmation_rejects_an_alternative_to_the_unique_lexical_candidate(self):
        index = PassageIndex(
            ["Robin Smith directs films.", "Robin Chapman writes poetry."]
        )
        q = "Who is Robin Smitth?"
        names = missing_names(q, index)
        self.assertEqual(repair_query(q, names, "Robin Chapman", confirm=True), q)
        self.assertIn(
            "Robin smith", repair_query(q, names, "Robin Smith", confirm=True)
        )
