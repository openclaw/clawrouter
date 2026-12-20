import unittest

from replay import MODELS, admissible, blind_panel, failed_ids, roster, tally


def task(topic, name="places.weather"):
    return {"question": [[{"role": "user", "content": topic}]], "function": [
        {"name": name, "parameters": {"properties": {"city": {}, "day": {}}, "required": ["city"]}}
    ]}


def leg(result):
    return {"result": result, "latency": 2., "input_token_count": 10, "output_token_count": 3}


class FrontierContract(unittest.TestCase):
    def test_modes_and_exact_keys(self):
        functions = task("")["function"]
        for answer in ('[places.weather(city="Rome")]', [{"places_weather": '{"city":"Rome"}'}]):
            self.assertTrue(admissible(answer, functions))
        for answer in ("[places.weather(day=2)]", "[places.weather(city=4, unknown=1)]",
                       "[places.weather(4)]", "[places.weather(city=2), places.weather(city=5)]",
                       [{"places_weather": "invalid"}], []):
            self.assertFalse(admissible(answer, functions))
        self.assertFalse(admissible("[places_weather(city=2)]", functions + task("", "places_weather")["function"]))

    def test_failures_must_account_for_entire_roster(self):
        good = [{"total_count": 2, "correct_count": 1}, {"id": "a", "valid": False}]
        self.assertEqual(failed_ids(good, {"a", "b"}), {"a"})
        for data in (good + [good[1]], [good[0], {"id": "x", "valid": False}],
                     [good[0], {"id": "a", "valid": True}], [good[0]]):
            with self.assertRaises(ValueError):
                failed_ids(data, {"a", "b"})

    def test_confirmation_excludes_shared_tool_families(self):
        tasks = {"a": task("weather"), "b": task("translate"), "c": task("book", "library.book")}
        self.assertEqual(roster(tasks, False), ({"a"}, 1))
        self.assertEqual(roster(tasks, True), ({"c"}, 2))

    def test_called_even_when_alternate_fails(self):
        tasks = {"a": task("weather"), "b": task("weather today")}
        predictions = {w: {case: leg("[]") for case in tasks} for w in MODELS}
        predictions["gpt"]["a"] = leg('[places.weather(city="Rome")]')
        panel = blind_panel(tasks, predictions)
        failures = {w: set(tasks) for w in MODELS}
        failures["gpt"].remove("a")
        result = tally(predictions, panel, failures)
        arm = result["policies"]["opus_to_gpt"]
        self.assertEqual((arm["correct"], arm["rescues"], arm["harms"], arm["switches"]), (1, 1, 0, 1))
        self.assertEqual((arm["calls"], arm["input_tokens"], arm["summed_seconds"]), (4, 40, 8))
        self.assertEqual(result["native_oracle"], 1)
