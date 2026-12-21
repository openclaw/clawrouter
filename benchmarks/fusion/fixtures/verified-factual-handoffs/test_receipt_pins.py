import unittest
from unittest.mock import patch

from local_receipts import PINS, check_installed, validate_receipt


class ReceiptPins(unittest.TestCase):
    def test_a_study_can_pin_a_distinct_model_without_extending_older_journals(self):
        pins = {"new-checkpoint": "a" * 64}
        receipt = {"model": "new-checkpoint", "answer": "ok", "prompt_tokens": 2, "output_tokens": 1}
        validate_receipt(receipt, pins)
        with self.assertRaises(ValueError):
            validate_receipt(receipt)
        with patch("local_receipts.urllib.request.urlopen"), patch("local_receipts.json.load") as load:
            load.return_value = {"models": [{"name": "new-checkpoint", "digest": "a" * 64}]}
            check_installed(pins=pins)
            with self.assertRaises(ValueError):
                check_installed()
            with self.assertRaises(ValueError):
                check_installed(pins={"new-checkpoint": "b" * 64})
        self.assertNotIn("new-checkpoint", PINS)
