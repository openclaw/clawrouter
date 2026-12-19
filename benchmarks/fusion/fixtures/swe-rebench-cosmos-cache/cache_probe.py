"""Exercise the Cosmos cache readers and consumers with real Airflow Variables."""

import json
import sys
from pathlib import Path
from unittest.mock import patch


def exercise(repo, scratch, suite):
    sys.path.insert(0, str(repo))
    from airflow.models import Variable
    from cosmos import settings
    from cosmos.config import ProjectConfig, RenderConfig
    from cosmos.dbt.graph import DbtGraph
    from cosmos.dbt.selector import YamlSelectors

    project = scratch / "project"
    project.mkdir()
    (project / "dbt_project.yml").write_text("name: specimen\nversion: '1.0'\n")
    config = ProjectConfig(dbt_project_path=project)
    definitions = {
        "nightly": {
            "name": "nightly",
            "definition": {"method": "tag", "value": "night"},
        }
    }
    selectors = YamlSelectors.parse(definitions)
    identifier = "model.specimen.orders"
    ls = json.dumps(
        {
            "unique_id": identifier,
            "resource_type": "model",
            "package_name": "specimen",
            "original_file_path": "models/orders.sql",
        }
    )
    result = {}

    def observe(name, expected, action):
        try:
            actual = action()
        except Exception as exc:  # noqa: BLE001 -- the observed exception is a benchmark result.
            actual = {"error": type(exc).__name__, "message": str(exc)}
        result[name] = {"expected": expected, "actual": actual}

    def graph(name):
        return DbtGraph(
            project=config,
            render_config=RenderConfig(selector="nightly"),
            cache_identifier=name,
        )

    def ls_hit(g):
        return g.load_via_dbt_ls_cache() and sorted(g.nodes)

    def yaml_load(g):
        return g.load_parsed_selectors(definitions).raw

    settings.enable_cache = settings.enable_cache_dbt_ls = (
        settings.enable_cache_dbt_yaml_selectors
    ) = True
    if suite == "public":
        pending = graph("transition_ls")
        pending.save_dbt_ls_cache(ls)
        observe("ls.warm", [identifier], lambda: ls_hit(graph("transition_ls")))
        observe(
            "ls_to_yaml.getter_miss",
            True,
            lambda: not graph("transition_ls").get_yaml_selectors_cache(),
        )
        observe(
            "ls_to_yaml.load", definitions, lambda: yaml_load(graph("transition_ls"))
        )
        pending = graph("transition_yaml")
        pending.save_yaml_selectors_cache(selectors)
        observe(
            "yaml.warm",
            definitions,
            lambda: (
                graph("transition_yaml")
                .get_yaml_selectors_cache()["yaml_selectors"]
                .raw
            ),
        )
        observe(
            "yaml_to_ls.getter_miss",
            True,
            lambda: not graph("transition_yaml").get_dbt_ls_cache(),
        )
        observe(
            "yaml_to_ls.load",
            False,
            lambda: graph("transition_yaml").load_via_dbt_ls_cache(),
        )
        empty = graph("unused")
        observe("empty.ls", False, empty.load_via_dbt_ls_cache)
        observe("empty.yaml", definitions, lambda: yaml_load(empty))
    else:
        # Each mode has a separate filename when remote storage is configured.
        remote = scratch / "remote"
        g = graph("remote")
        (remote / g.cache_key).mkdir(parents=True)
        with patch("cosmos.dbt.graph._configure_remote_cache_dir", return_value=remote):
            g.save_dbt_ls_cache(ls)
            g.save_yaml_selectors_cache(selectors)
            observe("remote.both_ls", [identifier], lambda: ls_hit(graph("remote")))
            observe(
                "remote.both_yaml",
                definitions,
                lambda: (
                    graph("remote").get_yaml_selectors_cache()["yaml_selectors"].raw
                ),
            )
            rows = remote / g.cache_key
            (rows / "yaml_selectors_cache.json").write_bytes(
                (rows / "dbt_ls_cache.json").read_bytes()
            )
            observe(
                "remote.mixed_yaml", definitions, lambda: yaml_load(graph("remote"))
            )
        # YAML cache invalidation still has to honor changed selector definitions.
        g = graph("changed")
        g.save_yaml_selectors_cache(selectors)
        newer = {
            "daily": {"name": "daily", "definition": {"method": "tag", "value": "day"}}
        }
        observe("changed.yaml", newer, lambda: g.load_parsed_selectors(newer).raw)
        # Existing metadata-only or partially written entries must not break a reparse.
        for suffix, record in [
            ("metadata", {"version": "previous"}),
            ("partial", {"version": "previous", "raw_selectors_compressed": "AA=="}),
        ]:
            g = graph(suffix)
            Variable.set(g.cache_key, record, serialize_json=True)
            observe(suffix + ".yaml", definitions, lambda g=g: yaml_load(g))
        g = graph("disabled")
        g.save_dbt_ls_cache(ls)
        with patch.object(settings, "enable_cache_dbt_ls", False):
            observe("disabled.ls", False, g.load_via_dbt_ls_cache)
    return result


if __name__ == "__main__":
    repo, scratch, suite, out = sys.argv[1:]
    if suite not in {"public", "hidden"}:
        raise SystemExit("expected public or hidden")
    Path(out).write_text(
        json.dumps(exercise(Path(repo), Path(scratch), suite), sort_keys=True, indent=2)
    )
