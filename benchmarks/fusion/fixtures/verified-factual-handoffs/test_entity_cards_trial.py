import unittest
from dataclasses import replace
from types import SimpleNamespace

from blank_entity_cards import evaluate as blank_control
from entity_cards_trial import evaluate, packet
from resolve_entity import planned
from shadowlink import make_case
from synthesize import key
from test_contextual_entity import example


class EntityCardTrialTest(unittest.TestCase):
    def setUp(self):
        self.case = make_case("Top", *example())
        self.cases = [
            [self.case, replace(self.case, before="A concert at ", kind="Shadow")]
        ]
        self.cards = {u: None for u in self.case.options}
        self.packet = packet(self.case, self.cards)

    def test_imported_second_without_lead_batch_cannot_dispatch(self):
        second, _ = planned(self.packet, "cross_cards")[1]
        with self.assertRaisesRegex(ValueError, "complete lead batch"):
            evaluate((self.cases, self.cards), SimpleNamespace(done={key(second): {}}))

    def test_blank_control_reuses_identical_receipts(self):
        def journal():
            j = SimpleNamespace(done={})

            def ask(req):
                k = key(req)
                if k not in j.done:
                    j.done[k] = {
                        "key": k,
                        "answer": '{"choice":"C1"}',
                        "prompt_tokens": 10,
                        "output_tokens": 4,
                        "elapsed_ns": 2,
                        "stop": "stop",
                    }
                return j.done[k]

            j.ask = ask
            return j

        prior = journal()
        evaluate((self.cases, self.cards), prior)
        result = blank_control(
            (self.cases, self.cards, prior.done), SimpleNamespace(done={})
        )
        self.assertEqual(result["acquisition"]["calls"], 0)
        for arm in result["metrics"]:
            self.assertEqual(
                result["metrics"][arm]["full"], result["metrics"][arm]["blank"]
            )

    def test_agreement_skips_all_gated_seconds(self):
        j = SimpleNamespace(done={})
        _, labels = planned(self.packet, "lead")[0]
        label = next(k for k, v in labels.items() if v == self.packet["preferred"])

        def ask(req):
            k = key(req)
            if k not in j.done:
                j.done[k] = {
                    "key": k,
                    "answer": '{"choice":"' + label + '"}',
                    "prompt_tokens": 10,
                    "output_tokens": 4,
                    "elapsed_ns": 2,
                    "stop": "stop",
                }
            return j.done[k]

        j.ask = ask
        result = evaluate((self.cases, self.cards), j)
        self.assertEqual(result["escalations"], 0)
        self.assertEqual(
            result["acquisition"]["calls"], 4
        )  # titles and unconditional descriptions per passage
        for arm in ("same_ranked", "cross_ranked", "cross_cards", "lead"):
            self.assertEqual(result["metrics"][arm]["calls"], 2)
