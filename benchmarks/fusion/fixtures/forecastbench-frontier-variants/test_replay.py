import unittest

from replay import DAY, HIGH, MODELS, aligned, as_of_training, chronological, cohort, estimates, unique_rows


class ForecastPanelTests(unittest.TestCase):
    def test_cohort_uses_only_supported_questions_and_explicit_horizons(self):
        dates = ["2026-11-01", "2026-11-24"]
        rows = [{"source": "serpapi", "id": "flight", "question": "Will the departure delay in minutes grow?", "resolution_dates": dates},
                {"source": "serpapi", "id": "other", "question": "Another question", "resolution_dates": dates}]
        self.assertEqual(cohort(rows, DAY, [7, 30]), {("flight", d): "flights" for d in dates})
        with self.assertRaisesRegex(ValueError, "duplicate"):
            cohort(rows + rows, DAY, [7])

    def test_join_rejects_ambiguous_direction_duplicate_and_resolution_mismatch(self):
        key = ("price", "2026-11-01")
        selected = {key: "retail"}
        row = dict(source="serpapi", id=key[0], resolution_date=key[1], direction=None, resolved_to=0, resolved=True)
        with self.assertRaises(ValueError):
            unique_rows([row, row], selected)
        with self.assertRaises(ValueError):
            unique_rows([{**row, "direction": ["other"]}], selected)
        resolution = unique_rows([row], selected)
        forecast = {**row, "forecast": 0.3, "imputed": False, "forecast_due_date": DAY}
        systems = {"a": {key: forecast}, "b": {key: {**forecast, "imputed": True}}}
        cases, dropped = aligned(selected, resolution, systems, DAY)
        self.assertEqual((cases, sum(dropped.values())), ([], 1))
        for patch in ({"resolved_to": 1}, {"forecast": 1.1}, {"forecast": True}, {"forecast_due_date": "2026-10-24"}):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                aligned(selected, resolution, {"a": {key: {**forecast, **patch}}}, DAY)

    def test_mixed_and_same_family_means_use_requested_settings(self):
        forecasts = {(m, v): i / 10 + v / 10 for i, m in enumerate(MODELS) for v in (1, 2, 3)}
        arms = estimates(forecasts)
        self.assertAlmostEqual(arms["mixed-high"], (0.1 + 0.2 + 0.5) / 3)
        self.assertAlmostEqual(arms["gemini-three"], 0.4)
        self.assertAlmostEqual(arms["mixed-123"], (0.1 + 0.3 + 0.5) / 3)
        self.assertEqual(sum(k.startswith("balanced-") for k in arms), 6)
        self.assertAlmostEqual(arms["balanced-low-medium-high"], (0.2 + 0.4 + 0.5) / 3)

    def test_chronological_selection_uses_previous_outcomes_and_reports_unseen_items(self):
        p = {(m, v): i / 2 for i, (m, v) in enumerate(HIGH.items())}
        training = [(("old", "2026-11-01"), "retail", 0, p)]
        held = [(("new", "2026-11-29"), "retail", 1, p)]
        report = chronological(training, held)
        self.assertEqual(report["routedCalls"], {"gpt": 1})
        self.assertEqual(report["groups"]["unseen"]["brier"]["routed"], 1)
        self.assertEqual(report["groups"]["seen"]["cases"], 0)

    def test_training_verifies_every_label_in_a_snapshot_published_before_the_holdout(self):
        key = ("retail-price", "2026-11-01")
        case = (key, "retail", 1, {})
        entry = dict(id=key[0], source="serpapi", resolution_date=key[1], direction=None,
                     resolved=True, resolved_to=1)
        release = {"forecast_due_date": DAY, "resolutions": [entry]}
        self.assertEqual(as_of_training([case, (("later", "2026-11-24"), "retail", 1, {})], release), [case])
        entry["resolved_to"] = 0
        with self.assertRaisesRegex(ValueError, "revised"):
            as_of_training([case], release)
