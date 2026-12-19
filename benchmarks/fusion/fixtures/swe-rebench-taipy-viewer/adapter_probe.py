"""Produce the viewer payload from the checked-out Taipy adaptor."""

import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from unittest.mock import Mock


def payloads(checkout, cases):
    sys.path.insert(0, str(checkout.resolve()))
    from taipy import Scope
    from taipy.core.data import DataNode, JSONDataNode
    from taipy.gui_core import _adapters

    if (
        Path(_adapters.__file__).resolve()
        != checkout.resolve() / "taipy/gui_core/_adapters.py"
    ):
        raise ValueError("wrong adaptor checkout")
    adapter = _adapters._GuiCoreDatanodeAdapter.__new__(
        _adapters._GuiCoreDatanodeAdapter
    )
    result = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, case in enumerate(cases):
            value = case["value"]
            if case["storage"] == "json":
                path = Path(tmp) / f"{i}.json"
                path.write_text(json.dumps(value))
                node = JSONDataNode(
                    "fixture",
                    Scope.GLOBAL,
                    last_edit_date=datetime(2025, 1, 1),
                    version="fixture",
                    properties={"path": str(path)},
                )
            else:
                node = Mock(spec=DataNode)
                node._last_edit_date = (
                    None if case["storage"] == "unavailable" else datetime(2025, 1, 1)
                )
                node.get_simple_label.return_value = "fixture"
                node.read.return_value = (
                    float("nan") if case["storage"] == "nan" else value
                )
            data = adapter._GuiCoreDatanodeAdapter__get_data(node)
            result.append(dict(case, payload=data))
    return result


if __name__ == "__main__":
    rows = payloads(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()))
    Path(sys.argv[3]).write_text(json.dumps(rows, allow_nan=False))
