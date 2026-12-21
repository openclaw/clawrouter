import unittest

from answer_routing import MENUS, fit, held_out, route, summary


class AnswerRoutingTests(unittest.TestCase):
    def row(self, image, family, *, pair=("yes", "no"), winning=()):
        return dict(id=image, image=image, family=family, pair=pair,
                    hits={arm: arm in winning for arm in ("qwen", "gpt", "panel_llava", "panel_deplot")})

    def test_only_external_images_and_families_can_calibrate(self):
        rows = [self.row("target", "a", winning=("panel_deplot",))]
        rows += [self.row("another", "a", winning=("gpt",)) for _ in range(15)]
        rows += [self.row("target", "b", winning=("gpt",)) for _ in range(15)]
        rows += [self.row("external", "b", winning=("panel_deplot",)) for _ in range(6)]
        policy = "choose_with_table_reader"
        self.assertEqual(held_out(rows)[0]["routes"][policy], "panel_deplot")
        # Five extra correct predictions only tie the conservative fallback.
        self.assertEqual(held_out(rows[:-1])[0]["routes"][policy], "qwen")

    def test_agreement_and_unseen_patterns(self):
        menu = MENUS["choose_with_table_reader"]
        seen = fit([self.row("external", "b", winning=("gpt",)) for _ in range(8)])
        self.assertEqual(route(("yes", "no"), seen, menu), "gpt")
        self.assertEqual(route(("no", "yes"), seen, menu), "qwen")
        self.assertEqual(route((None, None), seen, menu), "qwen")
        self.assertEqual(route(("yes", "yes"), {("yes", "yes"): {"gpt": 100}}, menu), "qwen")

    def test_cost_of_observing_answers_and_sharing_an_extraction(self):
        menu = "choose_with_table_reader"
        first = self.row("chart", "a", winning=("qwen", "panel_deplot"))
        rows = [{**first, "routes": {menu: "qwen"}}, {**first, "routes": {menu: "panel_deplot"}}]
        result = summary(rows, menu)
        self.assertEqual(result["calls"], {"qwen": 2, "gpt": 2, "deplot": 1})
        rows[0]["routes"][menu] = "panel_deplot"
        self.assertEqual(summary(rows, menu)["extracted_images"], 1)
        self.assertEqual(summary(rows, menu)["calls"]["deplot"], 2)


if __name__ == "__main__":
    unittest.main()
