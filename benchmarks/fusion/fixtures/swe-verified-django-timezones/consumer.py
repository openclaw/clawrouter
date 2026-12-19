"""Consumer checks for per-connection and per-expression datetime conversion."""
from datetime import datetime, timezone
import json
from pathlib import Path
import sys


def observe(issue, source):
    sys.path.insert(0, str(source))
    import django
    import pytz
    from django.conf import settings

    if Path(django.__file__).resolve() != source / "django/__init__.py":
        raise ValueError("wrong source")
    connection_zone = "Europe/Paris" if issue == "11138" else "UTC"
    settings.configure(INSTALLED_APPS=[], USE_TZ=True, TIME_ZONE="UTC",
                       DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3",
                                              "NAME": ":memory:", "TIME_ZONE": connection_zone}})
    django.setup()
    from django.db import connection, models
    from django.db.models.functions import TruncDate, TruncTime
    from django.utils.timezone import override

    class Event(models.Model):
        timestamp = models.DateTimeField()
        class Meta:
            app_label = "consumer"
            db_table = "event"

    with connection.schema_editor() as editor:
        editor.create_model(Event)
    instants = [datetime(2019, 1, 1, 23, 30, tzinfo=timezone.utc),
                datetime(2019, 7, 1, 22, 30, tzinfo=timezone.utc),
                datetime(2019, 3, 31, 1, 30, tzinfo=timezone.utc)]
    result = {"target": {}, "control": {}}
    def record(group, name, f, expected):
        try:
            actual = f()
            verdict = "pass" if actual == expected else "mismatch"
        except Exception as exc:
            verdict = type(exc).__name__
        if name in result[group]:
            raise ValueError("duplicate case")
        result[group][name] = verdict

    for n, instant in enumerate(instants):
        row = Event.objects.create(timestamp=instant)
        query = Event.objects.filter(pk=row.pk)
        record("control", f"{n}/instant", lambda: query.get().timestamp, instant)
        if issue == "11138":
            with connection.cursor() as cursor:
                cursor.execute("SELECT timestamp FROM event WHERE id = %s", [row.pk])
                stored = cursor.fetchone()[0]
            record("control", f"{n}/database-wall-clock", lambda: stored,
                   instant.astimezone(pytz.timezone(connection_zone)).replace(tzinfo=None))
            for tz in ["UTC", "Europe/Paris", "America/New_York", "Asia/Kathmandu"]:
                expected = instant.astimezone(pytz.timezone(tz))
                with override(tz):
                    record("target", f"{n}/{tz}/date", lambda: query.filter(timestamp__date=expected.date()).exists(), True)
                    record("target", f"{n}/{tz}/hour", lambda: query.filter(timestamp__hour=expected.hour).exists(), True)
                    record("target", f"{n}/{tz}/time", lambda: query.annotate(t=TruncTime("timestamp")).get().t, expected.time())
        elif issue == "13363":
            for active in ["UTC", "Europe/Paris"]:
                with override(active):
                    local = instant.astimezone(pytz.timezone(active))
                    record("control", f"{n}/{active}/inherited-date",
                           lambda: query.annotate(d=TruncDate("timestamp")).get().d, local.date())
                    record("control", f"{n}/{active}/inherited-time",
                           lambda: query.annotate(t=TruncTime("timestamp")).get().t, local.time())
                    for name in ["America/New_York", "Asia/Kathmandu"]:
                        zone = pytz.timezone(name)
                        expected = instant.astimezone(zone)
                        record("target", f"{n}/{active}/{name}/date",
                               lambda: query.annotate(d=TruncDate("timestamp", tzinfo=zone)).get().d, expected.date())
                        record("target", f"{n}/{active}/{name}/time",
                               lambda: query.annotate(t=TruncTime("timestamp", tzinfo=zone)).get().t, expected.time())
        else:
            raise ValueError(issue)
    return result


if __name__ == "__main__":
    print(json.dumps(observe(sys.argv[1], Path(sys.argv[2]).resolve()), sort_keys=True))
