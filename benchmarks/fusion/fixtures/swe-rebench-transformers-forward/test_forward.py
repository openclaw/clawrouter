import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from forward import HERE, require_digest


class ForwardChecksTest(unittest.TestCase):
    def setUp(self):
        self.programs = json.loads((HERE / "forward.json").read_bytes())["programs"]

    def test_real_forward_assignment_distinguishes_the_parent(self):
        for actor, result in self.programs.items():
            self.assertEqual(
                result["assignment"], dict.fromkeys(("1", "8", "32"), actor != "parent")
            )

    def test_clearing_a_populated_field_distinguishes_the_two_revisions(self):
        for kind in ("pooled", "unpooled"):
            neutral = self.programs["neutralrevision"]["transitions"][kind]
            guided = self.programs["namerevision"]["transitions"][kind]
            self.assertEqual(
                neutral, {"started": True, "cleared": False, "restored": True}
            )
            self.assertEqual(
                guided, {"started": True, "cleared": True, "restored": True}
            )
            self.assertEqual(self.programs["direct"]["transitions"][kind], guided)
            self.assertEqual(self.programs["fresh"]["transitions"][kind], guided)

    def test_changed_inputs_do_not_enter_the_native_replay(self):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp) / "artifact.json"
            p.write_bytes(b"original")
            original = hashlib.sha256(p.read_bytes()).hexdigest()
            require_digest(p, original)
            p.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "unexpected digest"):
                require_digest(p, original)


if __name__ == "__main__":
    unittest.main()
