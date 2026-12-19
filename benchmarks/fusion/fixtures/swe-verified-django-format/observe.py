"""Probe Django formatting behavior using public examples and independent values."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP, localcontext
import json
from pathlib import Path
import sys


def float_text(value, places):
    with localcontext() as context:
        context.prec = 100
        rounded = value.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
        return f"{rounded:.{places}f}"


def cases(issue):
    from django.template import Context, Engine
    from django.template.defaultfilters import date as template_date, floatformat
    from django.utils import dateformat, dateparse, formats, numberformat
    from django.utils.functional import lazy
    from django.utils.timesince import timesince

    if issue == "10999":
        for hours, minutes, seconds in ((-1, -2, -3), (2, -3, -4), (-12, -34, -56), (0, -5, -7)):
            text = f"{hours}:{minutes}:{seconds}"
            yield "target", text, dateparse.parse_duration, (text,), timedelta(hours=hours, minutes=minutes, seconds=seconds)
        yield "control", "positive", dateparse.parse_duration, ("1:02:03",), timedelta(hours=1, minutes=2, seconds=3)
        yield "control", "minutes", dateparse.parse_duration, ("02:03",), timedelta(minutes=2, seconds=3)
    elif issue == "11206":
        for exponent, digits in ((200, 2), (201, 1), (300, 4), (999, 0)):
            yield "target", f"1e-{exponent}/{digits}", numberformat.format, (Decimal(1).scaleb(-exponent), ".", digits), float_text(Decimal(0), digits)
        yield "control", "regular", numberformat.format, (Decimal("12.34"), ".", 2), "12.34"
        yield "control", "decimal point", numberformat.format, (Decimal("0.50"), ",", 2), "0,50"
    elif issue in ("13670", "14373"):
        directive = "y" if issue == "13670" else "Y"
        for year in (1, 9, 23, 99, 123, 901, 999, 1000, 2024):
            value = date(year, 4, 5)
            expected = f"{year % 100:02d}" if directive == "y" else f"{year:04d}"
            yield "target" if year < 1000 else "control", str(year), dateformat.format, (value, directive), expected
    elif issue == "15741":
        value = date(2021, 4, 5)
        for fmt, expected in (("Y-m-d", "2021-04-05"), ("d/m/Y", "05/04/2021"),
                              ("Y", "2021"), ("DATE_FORMAT", "April 5, 2021")):
            formats.reset_format_cache()
            wrapped = lazy(lambda text: text, str)(fmt)
            yield "target", fmt, template_date, (value, wrapped), expected
        yield "control", "date", template_date, (value, "Y-m-d"), "2021-04-05"
        yield "control", "plain lookup", formats.get_format, ("Y-m-d",), "Y-m-d"
    elif issue == "15863":
        for text, places in (("42.12345678901234567890", 20), ("-3.12345678901234567894", 19),
                             ("0.000000000000000000012345", 24), ("999999999999999.99999", 5)):
            value = Decimal(text)
            def render(number, precision):
                template = Engine().from_string("{{ value|floatformat:precision }}")
                return template.render(Context({"value": number, "precision": precision}))
            yield "target", text, render, (value, places), float_text(value, places)
        yield "control", "round 1.25", floatformat, (Decimal("1.25"), 1), "1.3"
        yield "control", "integer", floatformat, (3, 2), "3.00"
    elif issue == "16429":
        for offset in (-5, 0, 9):
            tz = timezone(timedelta(hours=offset))
            for month in (2, 3):
                start, end = datetime(2020, 1, 1, 12), datetime(2020, month, 1, 12)
                yield "target", f"{offset}/{month}", timesince, (start.replace(tzinfo=tz), end.replace(tzinfo=tz)), timesince(start, end)
        start, end = datetime(2020, 1, 1, 12), datetime(2020, 1, 3, 12)
        yield "control", "two days", timesince, (start, end), "2\xa0days"
        yield "control", "same time", timesince, (start, start), "0\xa0minutes"
    elif issue == "16485":
        for text in ("0.00", "0.0", "0.000000"):
            yield "target", text, floatformat, (text, 0), "0"
            yield "target", "Decimal " + text, floatformat, (Decimal(text), 0), "0"
        yield "control", "nonzero", floatformat, ("1.5", 0), "2"
        yield "control", "two places", floatformat, ("0.00", 2), "0.00"
    else:
        raise ValueError(issue)


def observe(issue, source):
    sys.path.insert(0, str(source))
    import django
    from django.conf import settings

    if Path(django.__file__).resolve() != source / "django/__init__.py":
        raise ValueError("incorrect Django source")
    settings.configure(USE_I18N=False, USE_L10N=(issue == "15741"), USE_TZ=True, TIME_ZONE="UTC",
                       LANGUAGE_CODE="en-us", INSTALLED_APPS=[],
                       TEMPLATES=[{"BACKEND": "django.template.backends.django.DjangoTemplates"}])
    django.setup()
    result = {"target": {}, "control": {}}
    for group, name, function, args, expected in cases(issue):
        try:
            actual = function(*args)
            status = "pass" if actual == expected else "mismatch"
        except Exception as error:
            status = type(error).__name__
        if name in result[group]:
            raise ValueError("duplicate probe")
        result[group][name] = status
    return result


if __name__ == "__main__":
    print(json.dumps(observe(sys.argv[1], Path(sys.argv[2]).resolve()), sort_keys=True))
