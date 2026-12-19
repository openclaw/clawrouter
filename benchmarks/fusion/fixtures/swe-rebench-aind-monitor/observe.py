"""Measure one materialized program in a fresh interpreter."""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from probe import observe
from schema_probe import inspect

repo = Path(sys.argv[1]).resolve()
members = json.loads(sys.argv[2])
print(json.dumps({"consumers": observe(repo), **inspect(repo, members)}))
