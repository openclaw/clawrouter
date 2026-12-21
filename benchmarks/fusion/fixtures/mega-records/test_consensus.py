import unittest

from archive import parse
from consensus import assemble
from evaluate import matches, medoid, split


class RecordTests(unittest.TestCase):
    def test_return_source_value_and_ignore_missing(self):
        records = [{"v": " Eve ", "blank": "", "x": None, "n": 0},
                   {"v": "Straße", "x": [1], "n": "0"},
                   {"v": " STRASSE ", "x": "new", "other": 7}]
        self.assertEqual(assemble(["v", "blank", "x", "n", "missing"], records),
                         {"record": {"v": "Straße", "blank": "", "x": "new", "n": 0},
                          "sources": {"v": 1, "blank": 0, "x": 2, "n": 0}})
        self.assertEqual(matches({}, {"v": ""}), set())
        self.assertEqual(matches({"v": "e\u0301"}, {"v": "é"}), {"v"})

    def test_ties_and_whole_record_agreement(self):
        records = {"a": {"x": 1, "y": 1}, "b": {"x": 2, "y": 1}, "c": {"x": 2, "y": 3}}
        self.assertEqual(medoid(records, list(records), ["x", "y"]), "b")
        for fields, rows in [(["x", "x"], [{}]), ([], [{}]), (["x"], []), (["x"], ["bad"])]:
            with self.assertRaises(ValueError):
                assemble(fields, rows)

    def test_final_scalar_records(self):
        self.assertEqual(parse("Answer: {'x':'early'}\nFinal Answer:\n```json\n{\"x\":true,\"y\":0}\n```"), {"y": 0})
        self.assertEqual(parse("Preamble\n{'x': 'A', 'y': None, 'z': [1]}"), {"x": "A"})
        for raw in ['{"x": 1, "x": 2}', "{'x': 1, 'x': 2}", 'Answer: {"x": 1', 'No answer',
                    'Answer: {"x": 1}\nFinal Answer: unknown', 'Answer: {"x": NaN}']:
            self.assertEqual(parse(raw), {}, raw)

    def test_split_removes_training_rows_with_any_shared_held_path(self):
        rows = [{"index": 0, "images": ["a"]}, {"index": 1, "images": ["b", "c"]},
                {"index": 4, "images": ["b"]}]
        self.assertEqual(split(rows), ([rows[0]], [rows[2]]))
