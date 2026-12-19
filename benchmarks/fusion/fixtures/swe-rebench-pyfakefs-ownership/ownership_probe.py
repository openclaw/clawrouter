"""Exercise public pyfakefs handles after setup locals go out of scope."""

import gc
import json
import sys
import traceback
import weakref
from pathlib import Path


def run(checkout):
    sys.path.insert(0, str(checkout))
    from pyfakefs import fake_filesystem as ff

    if Path(ff.__file__).resolve() != checkout / "pyfakefs/fake_filesystem.py":
        raise ValueError("wrong checkout")

    def make(label):
        fs = ff.FakeFilesystem()
        fs.create_file("/specimen/" + label)
        return fs, ff.FakeOsModule(fs), weakref.ref(fs)

    observations = {}

    def observe(name, operation, expected):
        try:
            actual = operation()
        except Exception as exc:  # noqa: BLE001 - any candidate exception is observable
            frames = []
            for f in traceback.extract_tb(exc.__traceback__):
                frame = Path(f.filename).resolve()
                if frame.is_relative_to(checkout):
                    frames.append(
                        {
                            "path": str(frame.relative_to(checkout)),
                            "line": f.lineno,
                            "name": f.name,
                        }
                    )
            actual = {
                "error": type(exc).__name__,
                "message": str(exc),
                "frames": frames,
            }
        observations[name] = {"actual": actual, "expected": expected}

    for mode in ("explicit", "os_handle", "path_handle"):
        fs, os_module, lifetime = make("alpha")
        handle = os_module.path if mode == "path_handle" else os_module
        del os_module
        if mode != "explicit":
            del fs
        gc.collect()
        path = handle if mode == "path_handle" else handle.path
        observe(
            mode + ".join",
            lambda path=path: path.join("/specimen", "alpha"),
            "/specimen/alpha",
        )
        observe(
            mode + ".exists", lambda path=path: path.exists("/specimen/alpha"), True
        )
        observe(
            mode + ".missing", lambda path=path: path.exists("/specimen/missing"), False
        )
        if mode != "path_handle":
            observe(
                mode + ".list",
                lambda handle=handle: sorted(handle.listdir("/specimen")),
                ["alpha"],
            )
        if mode == "explicit":
            del fs
        del path, handle
        gc.collect()
        observe(mode + ".released", lambda lifetime=lifetime: lifetime() is None, True)
    fs1, one, r1 = make("one")
    fs2, two, r2 = make("two")
    del fs1, fs2
    gc.collect()
    observe(
        "isolation",
        lambda one=one, two=two: [
            sorted(one.listdir("/specimen")),
            sorted(two.listdir("/specimen")),
        ],
        [["one"], ["two"]],
    )
    del one, two
    gc.collect()
    observe("isolation.released", lambda: r1() is None and r2() is None, True)
    return observations


if __name__ == "__main__":
    print(json.dumps(run(Path(sys.argv[1]).resolve()), sort_keys=True))
