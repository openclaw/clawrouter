import unittest

from mqm_openings import PAIR, development, evaluate, parent_work, parse_annotations


class MqmTests(unittest.TestCase):
    def test_counts_multiple_target_errors_and_excludes_source_issues(self):
        def item(cat, severity, editor="editor"):
            return dict(system=PAIR[0], doc="doc", docSegId="1", rater=editor, category=cat, severity=severity)
        rows = [item("source issue", "major"), item("style", "minor"),
                item("accuracy/omission", "major"), item("non-translation!", "critical")]
        grade = parse_annotations(rows)["doc"][1][PAIR[0]]
        self.assertEqual((grade["major"], grade["score"]), (2, 0))
        with self.assertRaisesRegex(ValueError, "one editor"):
            parse_annotations(rows + [item("style", "minor", editor="other")])

    def test_separate_later_editor_and_opening_exclusion(self):
        train = next(f"train-{i}" for i in range(100) if development(f"train-{i}"))
        test = next(f"test-{i}" for i in range(100) if not development(f"test-{i}"))
        def grades(errors, editors):
            return {m: dict(major=n, editor=e, score=0 if n else 100)
                    for m, n, e in zip(PAIR, errors, editors, strict=True)}
        baseline = grades([0, 0], ["a", "b"])
        result = evaluate({("test", train): {1: baseline}, ("test", test): {
            1: grades([1, 0], ["x", "y"]), 2: grades([1, 0], ["z", "w"]), 3: grades([0, 1], ["x", "z"])}})
        self.assertEqual(result["switches"], 1)
        self.assertEqual(result["all_editors"]["segments"], 2)
        separate = result["independent_editors"]
        self.assertEqual(separate["segments"], 1)
        self.assertEqual(separate["policies"]["opening"]["flagged"], 0)
        self.assertEqual(separate["policies"]["direction"]["flagged"], 1)


    def test_literary_chunk_suffixes_share_a_source_work(self):
        self.assertEqual(parent_work("test-en-literary_title_chunk_2_words_800"), "test-en-literary_title")
        self.assertEqual(parent_work("test-en-news_title_chunk_2"), "test-en-news_title_chunk_2")
