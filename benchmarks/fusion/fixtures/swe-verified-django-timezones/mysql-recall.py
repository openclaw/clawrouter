"""Replay four saved repairs with the Django 11138 MySQL SQL builder."""
import argparse
from datetime import datetime, timedelta
import json
from pathlib import Path
import sqlite3
import sys
from zoneinfo import ZoneInfo

from observe import checked


def convert(text, source, target):
    instant = datetime.fromisoformat(text).replace(tzinfo=ZoneInfo(source))
    return instant.astimezone(ZoneInfo(target)).replace(tzinfo=None).isoformat(sep=" ")


def expected_time(stamp, source, target):
    local = datetime.fromisoformat(stamp)
    # These January and July dates are well outside the 2020 DST transitions.
    offsets = {"UTC": 0, "America/New_York": -5 if local.month == 1 else -4, "Asia/Tokyo": 9}
    return (local + timedelta(hours=offsets[target] - offsets[source])).isoformat(sep=" ")


def replay(source):
    checked(source / "django/db/backends/mysql/operations.py",
            "90c109458c9ab09a85d469b0d52e3f2cebf80b95d2c2e3eb12c2ff8f7352b3a6")
    checked(source / "django/db/backends/base/base.py",
            "eddbf4a3bb393c285138a471021ba6522b77b9c3c993b3dd4ce1a440ca5f5649")
    sys.path.insert(0, str(source))
    import django
    from django.conf import settings

    if Path(django.__file__).resolve() != source / "django/__init__.py":
        raise ValueError("wrong Django source")
    settings.configure(USE_TZ=True, TIME_ZONE="UTC", INSTALLED_APPS=[])
    django.setup()
    from django.db.backends.mysql.operations import DatabaseOperations
    from django.db.backends.sqlite3.base import DatabaseWrapper
    from mysql_recall_candidates import IssueOnly, LexicalExcerpt, ProductionExcerpt, ReviewerExcerpt

    methods = {"parent": DatabaseOperations, "production": ProductionExcerpt, "lexical": LexicalExcerpt,
               "reviewer": ReviewerExcerpt, "direct": IssueOnly}
    scores = {}
    sql = sqlite3.connect(":memory:")
    sql.create_function("CONVERT_TZ", 3, convert)
    targets = ("UTC", "America/New_York", "Asia/Tokyo")
    try:
        for arm, method in methods.items():
            counts = {"converted": 0, "same": 0, "disabled": 0}
            for enabled in (True, False):
                settings.USE_TZ = enabled
                for zone in (None, "America/New_York", "Asia/Tokyo"):
                    # Django's base wrapper owns the per-connection timezone property.
                    wrapper = DatabaseWrapper({"TIME_ZONE": zone, "NAME": ":memory:"})
                    ops = DatabaseOperations(wrapper)
                    for target in targets:
                        group = "same" if (zone or "UTC") == target else "converted"
                        if not enabled:
                            group = "disabled"
                        for stamp in ("2020-01-15 23:30:00", "2020-07-15 01:30:00"):
                            expected = expected_time(stamp, zone or "UTC", target) if enabled else stamp
                            try:
                                expression = method._convert_field_to_tz(ops, "stamp", target)
                                query = "SELECT " + expression + " FROM (SELECT ? AS stamp)"
                                observed = sql.execute(query, (stamp,)).fetchone()[0]
                            except (AttributeError, sqlite3.Error):
                                continue
                            counts[group] += int(observed == expected)
            scores[arm] = counts
    finally:
        sql.close()
    return scores


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="extracted, unmodified Django parent")
    print(json.dumps(replay(parser.parse_args().source.resolve()), indent=2))
