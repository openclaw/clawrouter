import unittest

from locale_repair import TREATMENTS, WITNESS, request, transfer
from pretty_bytes_suite import AVA_IMPORT, adapt
from study import MODELS, encode


class LocaleRepairTests(unittest.TestCase):
    def test_same_treatment_reaches_each_model_with_one_message(self):
        source = "export default x => x;"
        for treatment in TREATMENTS:
            first, second = [request(model, treatment, source) for model in MODELS]
            self.assertEqual(first["messages"], second["messages"])
            self.assertEqual(first["options"], second["options"])
            text = first["messages"][0]["content"]
            self.assertEqual("1.000 kB" in text, treatment == "counterexample")
        self.assertEqual(len(set(map(encode, transfer()))), 96)
        self.assertNotIn(encode(WITNESS), set(map(encode, transfer())))

    def test_counts_only_control_reports_actual_counts_and_keeps_caps(self):
        source = "export default x => x;"
        standard = request(MODELS[0], "counts_only", source)
        lower = request(
            MODELS[0], "counts_only", source, public_passed=0, differential_passed=29
        )
        self.assertEqual(lower["options"], standard["options"])
        self.assertEqual(
            standard["messages"][0]["content"]
            .replace("3/3 public", "0/3 public")
            .replace("47/47 differential", "29/47 differential"),
            lower["messages"][0]["content"],
        )

    def test_only_the_ava_import_changes(self):
        rest = "import prettyBytes from './index.js';\ntest('x', t => t.is(prettyBytes(7), '7 B'));\n"
        self.assertTrue(adapt(AVA_IMPORT + "\n" + rest).endswith("\n" + rest))
        with self.assertRaises(ValueError):
            adapt("import test from 'different';\n" + rest)
