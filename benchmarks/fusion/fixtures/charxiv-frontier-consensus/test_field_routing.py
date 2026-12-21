import unittest

from field_routing import cases, fit, selections


def row(fold, field, *, claude=0, gpt=0, gemini=0, panel=0):
    return dict(fold=fold, field=field, third=True,
                hits=dict(claude=claude, gpt=gpt, gemini=gemini, panel=panel))


class FieldRoutingTests(unittest.TestCase):
    def test_target_grades_and_held_papers_cannot_influence_field_choice(self):
        training = [row(1, "title", gpt=1), row(1, "legend", claude=1)]
        training += [row(0, "title", gemini=1) for _ in range(8)]
        target = [dict(fold=0, field=field) for field in ("title", "legend", "unknown")]
        self.assertEqual(selections(training, target, 5)["single"], ["gpt", "claude", "claude"])

    def test_penalty_counts_both_extra_requests_and_breaks_ties_by_preference(self):
        training = [row(1, "legend", panel=1), row(1, "legend", panel=1, claude=1)]
        self.assertEqual(fit(training, 0, 0)["all"]["legend"], "panel")
        self.assertEqual(fit(training, 0, 250)["all"]["legend"], "claude")
        self.assertEqual(fit(training, 0, 500)["all"]["legend"], "claude")

    def test_figures_from_one_paper_share_a_fold(self):
        raw = dict(claude="1", gpt="2", gemini="2")
        hits = dict(claude=0, gpt=1, gemini=1)
        rows = [(1, "a", raw, hits), (2, "b", raw, hits)]
        first, second = cases(rows, {"1": {"paper_id": "source"}, "2": {"paper_id": "source"}})
        self.assertEqual(first["fold"], second["fold"])
        self.assertEqual(first["hits"]["panel"], 1)


if __name__ == "__main__":
    unittest.main()
