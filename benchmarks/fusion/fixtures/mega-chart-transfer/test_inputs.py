import copy
import unittest

from inputs import joined
from mega_release import FILES, TASKS


def fixture():
    tasks = {}
    for name in TASKS:
        tasks[name] = {
            "global_description": name, "global_images": [], "example_info": {},
            "eval_type": "rule", "query_response": [{
                "query_idx": 0, "global_idx": name, "images": ["chart.png"],
                "query_text": "Read the chart.", "correct_answer": {"Answer": "2"},
                "scores": {"query": 0.75},
            }],
        }
    return {model: copy.deepcopy(tasks) for model in FILES}


class ChartJoinTests(unittest.TestCase):
    def test_exports_only_predictor_fields_image_hashes_and_native_grades(self):
        rows = joined(fixture())
        self.assertEqual(len(rows), len(TASKS))
        self.assertEqual(set(rows[0]), {"task", "domain", "intent", "field", "index", "images", "scores"})
        self.assertEqual(len(rows[0]["images"][0]), 64)
        self.assertEqual(list(rows[0]["scores"].values()), [0.75] * 3)

    def test_rejects_cross_model_mismatch(self):
        for field, value in (("images", ["other.png"]), ("correct_answer", {}), ("query_text", "Other?"),
                             ("query_idx", 1), ("global_idx", "another-id")):
            with self.subTest(field=field), self.assertRaises(ValueError):
                data = fixture()
                data["gpt"]["chart_vqa"]["query_response"][0][field] = value
                joined(data)

    def test_rejects_bad_numeric_score_or_media(self):
        for value in (-0.2, 1.1, True, "1", float("nan")):
            with self.subTest(value=value), self.assertRaises(ValueError):
                data = fixture()
                data["gpt"]["figureqa"]["query_response"][0]["scores"]["query"] = value
                joined(data)
        data = fixture()
        data["claude"]["figureqa"]["query_response"][0]["images"] = "chart.png"
        with self.assertRaisesRegex(ValueError, "image references"):
            joined(data)
