import itertools
import unittest

from consensus import assemble, read_record, whole_record
from transfer import image_groups


class TransferTests(unittest.TestCase):
    def test_all_early_exits_match_unconditional_panel_including_provenance(self):
        fields = ["x", "y"]
        candidates = [{}, {"x": ""}, {"x": "a", "y": 1}, {"x": " A ", "y": "1"}, {"x": "b", "y": 2}]
        for triple in itertools.product(candidates, repeat=3):
            for policy, combine in [("plurality", assemble), ("whole", whole_record)]:
                calls = []
                def reader(i):
                    calls.append(i)
                    return triple[i]
                result = read_record(fields, [lambda i=i: reader(i) for i in range(3)], policy=policy)
                expected = combine(fields, triple)
                self.assertEqual(calls, list(range(result.pop("calls"))))
                self.assertIn(len(calls), (2, 3))
                self.assertEqual(result, expected)
        def unused():
            self.fail("third reader called after complete agreement")
        self.assertEqual(read_record(["x"], [lambda: {"x": "A"}, lambda: {"x": "a"}, unused])["calls"], 2)

    def test_fill_preserves_explicit_blank_and_skips_unused_readers(self):
        def unused():
            self.fail("unused reader called")
        readers = [lambda: {"title": "", "year": None}, lambda: {"title": "other", "year": 2000}, unused]
        self.assertEqual(read_record(["title", "year"], readers, policy="fill"),
                         {"record": {"title": "", "year": 2000}, "sources": {"title": 0, "year": 1}, "calls": 2})
        for kwargs in [{"fields": [], "policy": "fill"}, {"fields": ["x"], "policy": "other"}]:
            with self.assertRaises(ValueError):
                read_record(readers=[unused] * 3, **kwargs)

    def test_components_include_transitive_shared_images(self):
        rows = [{"images": q} for q in [["a"], ["b"], ["c"], ["a", "b"], ["b", "d"], ["b", "c"], ["e"]]]
        self.assertEqual(image_groups(rows), [[0, 1, 2, 3, 4, 5], [6]])
