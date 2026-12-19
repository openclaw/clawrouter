"""Generate bounded formatting inputs with expected outputs independent of each repair."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
import json
import sys

from observe import float_text


def checks(issue):
    from django.template.defaultfilters import floatformat
    from django.utils import dateformat, dateparse, formats, numberformat
    from django.utils.functional import lazy
    from django.utils.timesince import timesince

    if issue == "10999":
        for h in (-16, -1, 0, 1, 16):
            for m in (-50, -1, 0, 1, 50):
                for s in (-50, -1, 0, 1, 50):
                    value = f"{h}:{m}:{s}"
                    yield value, dateparse.parse_duration, (value,), timedelta(hours=h, minutes=m, seconds=s)
    elif issue == "11206":
        for exponent in (10, 100, 198, 199, 200, 201, 300, 999):
            for mantissa in ("1", "9.8"):
                for places in (0, 1, 2, 4, 8):
                    value = Decimal(mantissa).scaleb(-exponent)
                    yield f"{value}/{places}", numberformat.format, (value, ".", places), float_text(Decimal(0), places)
    elif issue in ("13670", "14373"):
        directive = "y" if issue == "13670" else "Y"
        for year in range(1, 10000):
            expected = f"{year % 100:02d}" if directive == "y" else f"{year:04d}"
            yield str(year), dateformat.format, (date(year, 1, 1), directive), expected
    elif issue == "15741":
        for name in ("DATE_FORMAT", "TIME_FORMAT", "DATETIME_FORMAT", "YEAR_MONTH_FORMAT", "Y-m-d", "H:i", "d/m/Y"):
            for lang in ("en", "de", "fr"):
                for use_l10n in (True, False):
                    formats.reset_format_cache()
                    expected = formats.get_format(name, lang, use_l10n)
                    wrapped = lazy(lambda text: text, str)(name)
                    formats.reset_format_cache()
                    yield f"{name}/{lang}/{use_l10n}", formats.get_format, (wrapped, lang, use_l10n), expected
    elif issue == "15863":
        for sign in ("", "-"):
            for integer in ("0", "1", "42", "123456789012345"):
                for fraction in ("12345678901234567895", "00000000000000000005", "99999999999999999995"):
                    for places in (2, 15, 19, 20, 24):
                        number = Decimal(sign + integer + "." + fraction)
                        expected = float_text(number, places)
                        if Decimal(expected).is_zero():
                            expected = expected.lstrip("-")
                        yield f"{number}/{places}", floatformat, (number, places), expected
    elif issue == "16429":
        for month in (1, 4, 7):
            for day in (1, 15, 28):
                for offset in (-8, 0, 5.5, 9):
                    tz = timezone(timedelta(hours=offset))
                    start = datetime(2020, month, day, 9)
                    for count in (1, 3):
                        end = datetime(2020, month + count, day, 9)
                        yield f"{month}/{day}/{offset}/{count}", timesince, (start.replace(tzinfo=tz), end.replace(tzinfo=tz)), timesince(start, end)
    elif issue == "16485":
        for zero in ("0", "0.0", "0.00", "0000.000", "0e-20", "0.00000000000000000000"):
            for form in (str, Decimal):
                for places in (0, 1, 2, 6):
                    yield f"{form.__name__}/{zero}/{places}", floatformat, (form(zero), places), float_text(Decimal(0), places)
    else:
        raise ValueError(issue)


if __name__ == "__main__":
    case, source = sys.argv[1], Path(sys.argv[2]).resolve()
    sys.path.insert(0, str(source))
    import django
    from django.conf import settings

    assert Path(django.__file__).resolve() == source / "django/__init__.py"
    settings.configure(USE_I18N=False, USE_L10N=(case == "15741"), USE_TZ=True, TIME_ZONE="UTC",
                       LANGUAGE_CODE="en-us", INSTALLED_APPS=[])
    django.setup()
    passed = total = 0
    failures = []
    for name, function, args, expected in checks(case):
        total += 1
        try:
            actual = function(*args)
            ok = actual == expected
        except Exception as error:
            actual, ok = type(error).__name__, False
        passed += bool(ok)
        if not ok and len(failures) < 5:
            failures.append([name, str(expected), str(actual)])
    print(json.dumps({"passed": passed, "total": total, "examples": failures}))
