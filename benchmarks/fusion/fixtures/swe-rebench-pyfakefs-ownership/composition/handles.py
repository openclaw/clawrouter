"""Exercise directly retained IO handles across two independent filesystems."""

import gc
import json
from pathlib import Path
import sys
import weakref


def probe(checkout):
    sys.path.insert(0, str(checkout))
    from pyfakefs import fake_filesystem
    from pyfakefs.fake_filesystem_shutil import FakeShutilModule
    from pyfakefs.fake_io import FakeIoModule
    from pyfakefs.fake_open import FakeFileOpen

    if Path(fake_filesystem.__file__).resolve() != checkout / "pyfakefs/fake_filesystem.py":
        raise RuntimeError("wrong pyfakefs module")

    def read(opener):
        with opener("/example.txt") as stream:
            return stream.read()

    def make_handle(factory, content, size):
        fs = fake_filesystem.FakeFilesystem(total_size=size)
        fs.create_file("/example.txt", contents=content)
        return factory(fs), weakref.ref(fs)

    results = {}

    def record(name, operation, expected):
        try:
            actual = operation()
        except Exception as exc:
            actual = {"error": type(exc).__name__}
        results[name] = {"actual": actual, "expected": expected}

    for name, factory, operation, first_value, second_value in [
        ("open", FakeFileOpen, read, "left", "right"),
        ("io", FakeIoModule, lambda h: read(h.open), "left", "right"),
        ("shutil", FakeShutilModule, lambda h: h.disk_usage("/").total, 7000, 9000),
    ]:
        left, left_ref = make_handle(factory, "left", 7000)
        right, right_ref = make_handle(factory, "right", 9000)
        gc.collect()
        record(name + ".left_alongside", lambda: operation(left), first_value)
        record(name + ".right_alongside", lambda: operation(right), second_value)
        del left
        gc.collect()
        record(name + ".left_released", lambda: left_ref() is None, True)
        record(name + ".survivor", lambda: operation(right), second_value)
        del right
        gc.collect()
        record(name + ".right_released", lambda: right_ref() is None, True)
    return results


if __name__ == "__main__":
    print(json.dumps(probe(Path(sys.argv[1]).resolve()), sort_keys=True))
