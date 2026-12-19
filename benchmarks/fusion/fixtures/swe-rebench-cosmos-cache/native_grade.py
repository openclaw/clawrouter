"""Run the released graph module against a local copy of its public dbt dependency."""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

ARCHIVE_SHA256 = "39727918fd21028a839375126f40a532ad886d735b97c663ef124db78b9c0c6c"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("checkout", "index", "package", "archive"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    checkout = args.checkout.resolve()
    archive = args.archive.read_bytes()
    if hashlib.sha256(archive).hexdigest() != ARCHIVE_SHA256:
        parser.error("expected the dbt_utils 1.1.1 release archive")
    index = json.loads(args.index.read_bytes())
    if "dbt-labs/dbt_utils" not in index:
        parser.error("registry index does not contain dbt-labs/dbt_utils")
    package = json.loads(args.package.read_bytes())
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        mirror = root / "mirror"
        api = mirror / "api/v1"
        (api / "dbt-labs").mkdir(parents=True)
        (api / "index.json").write_text(json.dumps(index))
        (mirror / "dbt_utils-1.1.1.tar.gz").write_bytes(archive)
        handler = partial(SimpleHTTPRequestHandler, directory=str(mirror))
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            url = f"http://127.0.0.1:{server.server_port}/"
            downloads = package["versions"]["1.1.1"]["downloads"]
            downloads["tarball"] = url + "dbt_utils-1.1.1.tar.gz"
            downloads["hub"]["tarball"] = downloads["tarball"]
            (api / "dbt-labs/dbt_utils.json").write_text(json.dumps(package))
            home = root / "airflow"
            env = {
                "PATH": os.pathsep.join((str(Path(sys.executable).parent), os.defpath)),
                "LANG": "C.UTF-8",
                "TMPDIR": tmp,
                "AIRFLOW_CONFIG": str(home / "airflow.cfg"),
                "AIRFLOW__DATABASE__SQL_ALCHEMY_CONN": f"sqlite:///{home}/airflow.db",
                "HOME": tmp,
                "AIRFLOW_HOME": str(home),
                "AIRFLOW__CORE__DAGS_FOLDER": str(home / "dags"),
                "AIRFLOW__CORE__LOAD_EXAMPLES": "False",
                "AIRFLOW_CONN_EXAMPLE_CONN": "postgresql://fixture:fixture@127.0.0.1:5432/fixture",
                "POSTGRES_HOST": "127.0.0.1",
                "POSTGRES_PORT": "5432",
                "POSTGRES_USER": "fixture",
                "POSTGRES_PASSWORD": "fixture",
                "POSTGRES_DB": "fixture",
                "POSTGRES_SCHEMA": "public",
                "DBT_PACKAGE_HUB_URL": url,
                "DBT_SEND_ANONYMOUS_USAGE_STATS": "false",
                "PYTHONDONTWRITEBYTECODE": "1",
            }
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                subprocess.run(["airflow", "db", "migrate"], check=True, env=env)
                return subprocess.run(
                    [
                        sys.executable,
                        "-m",
                        "pytest",
                        "--no-header",
                        "-rA",
                        "--tb=line",
                        "--color=no",
                        "-p",
                        "no:cacheprovider",
                        "tests/dbt/test_graph.py",
                    ],
                    cwd=checkout,
                    env=env,
                    check=False,
                ).returncode
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    raise SystemExit(main())
