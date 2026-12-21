import unittest

from routing import ARMS, assign, signature, train


def record(image, family, question, winner):
    return dict(image=image, family=family, signature=signature(question), hits={a: a == winner for a in ARMS})


class RoutingTests(unittest.TestCase):
    def test_mask_values_and_keep_word_order(self):
        self.assertEqual(signature("Series A > 4.5"), signature("series A > 35"))
        self.assertNotEqual(signature("A > B"), signature("B > A"))

    def test_held_out_family_and_image_cannot_influence_its_pick(self):
        a = record("one", "bar", "growth", "gpt")
        b = record("two", "pie", "growth", "qwen")
        c = record("three", "pie", "other", "qwen")
        d = record("one", "pie", "growth", "gpt")
        e = record("four", "bar", "another", "qwen")
        rows, sizes = assign([a, b, c, d, e], remove_templates=False)
        self.assertEqual(sizes["bar"], 2)
        self.assertEqual(next(r for r in rows if r["family"] == "bar")["routes"]["solo"], "qwen")
        a["hits"] = {m: False for m in ARMS}
        again, _ = assign([a, b, c, d, e], remove_templates=False)
        self.assertEqual(again[0]["routes"], rows[0]["routes"])

    def test_duplicate_template_exclusion_and_tie_order(self):
        ab = [record("a1", "bar", "old 1", "gpt"), record("a2", "bar", "first", "qwen"),
              record("b1", "pie", "old 2", "gpt"), record("b2", "pie", "second", "qwen")]
        rows, sizes = assign(ab, remove_templates=True)
        self.assertEqual(sizes, {"bar": 1, "pie": 1})
        self.assertTrue(all(r["routes"]["solo"] == "qwen" for r in rows))
        r = ab[0] | {"hits": dict.fromkeys(ARMS, True)}
        self.assertEqual(set(train([r])(signature("new")).values()), {"qwen"})
