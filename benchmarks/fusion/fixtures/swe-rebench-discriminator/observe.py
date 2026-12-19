"""Run the real generator on a prepared checkout, then instantiate its generated models."""

import argparse
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile

from cases import examples, matched_types, wrong_primitive


def observe(checkout, work, matched=False):
    sys.path.insert(0, str(checkout / "src"))
    import datamodel_code_generator
    from datamodel_code_generator.__main__ import main
    from pydantic import ValidationError

    if not Path(datamodel_code_generator.__file__).resolve().is_relative_to(checkout / "src"):
        raise RuntimeError("generator did not load from the requested checkout")
    results = {}
    for case, schema, tags in (matched_types() if matched else examples()):
        directory = work / case.replace("/", "-")
        directory.mkdir()
        source, target = directory / "issue.json", directory / "model.py"
        source.write_text(json.dumps(schema))
        accepted, rejected = [], []
        error = None
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                code = main(["--input", str(source), "--input-file-type", "openapi",
                             "--output-model-type", "pydantic_v2.BaseModel", "--output", str(target)])
            if int(code) != 0:
                raise RuntimeError("generation failed")
            spec = importlib.util.spec_from_file_location("generated_" + case, target)
            model = importlib.util.module_from_spec(spec)
            sys.modules[spec.name] = model
            spec.loader.exec_module(model)
            for tag, branch, extra in zip(tags, ("Foo", "Bar"), ({"foo_count": 3}, {"bar_text": "v"}), strict=True):
                payload = extra if matched else {}
                try:
                    obj = model.Base.model_validate({"kind": tag, **payload}).root
                    value = obj.model_dump(mode="json")["kind"]
                    accepted.append(type(obj).__name__ == branch and type(value) is type(tag) and value == tag)
                except (ValidationError, TypeError, ValueError):
                    accepted.append(False)
                bad = wrong_primitive(tag)
                try:
                    model.Base.model_validate({"kind": bad, **payload})
                    rejected.append(False)
                except ValidationError:
                    rejected.append(True)
        except Exception as exc:
            error = type(exc).__name__
        results[case] = {"accept": accepted, "reject": rejected, "exception": error,
                         "pass": error is None and accepted == rejected == [True, True]}
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--work-dir", type=Path, help="parent directory for temporary generated modules")
    parser.add_argument("--matched-types", action="store_true", help="run the separate post-hoc paired type audit")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=args.work_dir) as tmp:
        print(json.dumps(observe(args.checkout.resolve(), Path(tmp), args.matched_types), sort_keys=True))
