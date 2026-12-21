import unittest

from frontier_numbers import screen_text
from mqm_numbers import decide, parse_texts_and_ratings, tally


class NumberRatingsTest(unittest.TestCase):
    def test_asset_ids_and_markup_are_not_source_numbers(self):
        self.assertIsNone(screen_text("<p>see the photo</p><img src='figure17.jpg'>"))
        self.assertIsNone(screen_text("<audio src='file20.mp3'></audio>"))
        text = screen_text("<p data-id='27'>1<b>0</b> &amp; 11</p><script>12</script><p>13</p>")
        self.assertEqual(text.split(), ["10", "&", "11", "13"])

    def test_require_all_ordered_source_numbers_and_track_year_trigger(self):
        self.assertEqual(decide("1994 at 17", "at 17", "1994 at 17"), (True, True, True))
        self.assertEqual(decide("1994 at 17", "at 17", "17 in 1994"), (True, False, True))
        self.assertEqual(decide("within days", "in 17", "in 17"), (False, False, False))

    def test_annotations_cannot_change_model_text_or_leak_error_tags(self):
        row = dict(system="GPT-4", doc="doc", docSegId="1", globalSegId="7", rater="editor",
                   source="<v>17</v> units", target="<v>20</v> units", severity="major", category="accuracy")
        other = dict(row, system="Claude-3.5", source="17 units", target="17 units", severity="minor")
        answers = parse_texts_and_ratings([row, dict(row, target="20 <v>units</v>"), other])["doc"][1]
        self.assertEqual(answers["GPT-4"]["target"], "20 units")
        report = tally([answers], "GPT-4", "Claude-3.5")
        self.assertEqual((report["swap_rescues"], report["first_errors"]), (1, 2))
        with self.assertRaises(ValueError):
            parse_texts_and_ratings([row, dict(other, globalSegId="8")])
        with self.assertRaises(ValueError):
            parse_texts_and_ratings([row, dict(row, target="21 units")])


if __name__ == "__main__":
    unittest.main()
