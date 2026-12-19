"""Post-release sensitivity on other directly constructed filesystem adapters."""

import gc
import json
import sys
from pathlib import Path


def run(checkout):
    sys.path.insert(0, str(checkout))
    from pyfakefs import (
        fake_filesystem,
        fake_filesystem_shutil,
        fake_io,
        fake_open,
        fake_pathlib,
    )

    assert (
        Path(fake_filesystem.__file__).resolve()
        == checkout / "pyfakefs/fake_filesystem.py"
    )

    def read(opener):
        with opener("/specimen/probe", "r") as f:
            return f.read()

    definitions = [
        ("open", fake_open.FakeFileOpen, lambda h: read(h), "example"),
        ("io", fake_io.FakeIoModule, lambda h: read(h.open), "example"),
        (
            "shutil",
            fake_filesystem_shutil.FakeShutilModule,
            lambda h: h.disk_usage("/").total,
            1000000,
        ),
        (
            "pathlib",
            fake_pathlib.FakePathlibModule,
            lambda h: h.Path("/specimen/probe").read_text(),
            "example",
        ),
    ]
    results = {}
    for name, factory, action, expected in definitions:
        for retained in (True, False):
            fs = fake_filesystem.FakeFilesystem(total_size=1000000)
            fs.create_file("/specimen/probe", contents="example")
            handle = factory(fs)
            if not retained:
                del fs
            gc.collect()
            try:
                actual = action(handle)
            except Exception as exc:  # noqa: BLE001 - any candidate exception is observable
                actual = {"error": type(exc).__name__, "message": str(exc)}
            results[name + (".retained" if retained else ".handle_only")] = {
                "actual": actual,
                "expected": expected,
            }
            del handle
            if retained:
                del fs
            gc.collect()
    return results


if __name__ == "__main__":
    print(json.dumps(run(Path(sys.argv[1]).resolve()), sort_keys=True))
