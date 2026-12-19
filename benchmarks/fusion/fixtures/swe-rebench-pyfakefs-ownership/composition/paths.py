"""Read two fake path handles before and after releasing the second store."""

import gc
import json
from pathlib import Path
import sys


def probe(checkout):
    sys.path.insert(0, str(checkout))
    from pyfakefs import fake_filesystem

    if Path(fake_filesystem.__file__).resolve() != checkout / "pyfakefs/fake_filesystem.py":
        raise RuntimeError("wrong pyfakefs module")

    def build(name):
        fs = fake_filesystem.FakeFilesystem()
        fs.create_file("/project/" + name, contents=name + "!")
        fs.create_symlink("/project/alias", "/project/" + name)
        return fs, fake_filesystem.FakeOsModule(fs)

    results = {}

    def record(label, handle, name):
        target = "/project/" + name
        for key, operation, expected in [
            ("resolve", lambda: handle.path.realpath("/project/alias"), target),
            ("same", lambda: handle.path.samefile("/project/alias", target), True),
            ("size", lambda: handle.path.getsize("/project/alias"), len(name) + 1),
        ]:
            try:
                actual = operation()
            except Exception as exc:
                actual = {"error": type(exc).__name__, "message": str(exc)}
            results[label + "." + key] = {"actual": actual, "expected": expected}

    first_fs, first = build("oak")
    record("first_alone", first, "oak")
    other_fs, other = build("maple")
    record("first_together", first, "oak")
    record("other_together", other, "maple")
    del other, other_fs
    gc.collect()
    record("first_after_drop", first, "oak")
    return results


if __name__ == "__main__":
    print(json.dumps(probe(Path(sys.argv[1]).resolve()), sort_keys=True))
