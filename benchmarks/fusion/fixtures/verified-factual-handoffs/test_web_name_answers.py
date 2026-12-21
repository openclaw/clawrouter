import unittest

from web_name_answers import grade, labels
from web_name_repair import PassageIndex, name_passages


class WebNameTests(unittest.TestCase):
    def test_topic_reach_requires_the_complete_contiguous_name(self):
        index = PassageIndex(
            [
                "Ada and her siblings lived here.",
                "Ada Vale grew up here.",
                "Vale is a town.",
            ]
        )
        self.assertEqual(
            [index.texts[i] for i in name_passages(index, "ada vale")],
            ["Ada Vale grew up here."],
        )
        self.assertEqual(name_passages(index, "ada north"), set())

    def test_gold_requires_complete_consistent_parse_answers(self):
        name = {
            "AnswerType": "Entity",
            "AnswerArgument": "m-id",
            "EntityName": "North Hall",
        }
        literal = {"AnswerType": "Value", "AnswerArgument": "1992"}
        row = {"Parses": [{"Answers": [name, literal]}, {"Answers": [literal, name]}]}
        self.assertEqual(labels(row), {"north hall", "1992"})
        row["Parses"][0]["Answers"].pop()
        self.assertEqual(labels(row), set())
        self.assertEqual(
            labels(
                {
                    "Parses": [
                        {
                            "Answers": [
                                {
                                    "AnswerType": "Entity",
                                    "AnswerArgument": "m-id",
                                    "EntityName": None,
                                }
                            ]
                        }
                    ]
                }
            ),
            set(),
        )

    def test_credited_answer_must_appear_in_its_returned_source(self):
        docs = {"A": "The title is North Hall.", "B": "The play premiered in 1992."}
        hits, unknown = grade(
            '{"A":"North Hall","B":"North Hall","Z":"1992"}',
            docs,
            {"north hall", "1992"},
        )
        self.assertEqual(set(hits), {"north hall"})
        self.assertEqual(unknown, 2)
        self.assertEqual(
            grade('{"A":"North Hall","A":null}', docs, {"north hall"}), ({}, 1)
        )
