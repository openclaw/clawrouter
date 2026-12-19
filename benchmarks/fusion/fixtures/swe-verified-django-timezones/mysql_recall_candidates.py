"""Frozen DeepSeek V4 Pro methods from the four source-selection arms."""
from django.conf import settings


class ProductionExcerpt:
    def _convert_field_to_tz(self, field_name, tzname):
        if not settings.USE_TZ:
            return field_name
        if not self.connection.timezone_name or self.connection.timezone_name == tzname:
            return field_name
        # Use CONVERT_TZ only if time zone tables are available in MySQL.
        if self.has_zoneinfo_database:
            return "CONVERT_TZ(%s, '%s', '%s')" % (field_name, self.connection.timezone_name, tzname)
        else:
            # Without zoneinfo tables, we cannot convert. Raise a warning and return field as-is.
            return field_name


class LexicalExcerpt:
    def _convert_field_to_tz(self, field_name, tzname):
        if not settings.USE_TZ:
            return field_name
        tzname_sql = self._convert_tzname_to_sql(tzname)
        return "CONVERT_TZ(%s, 'UTC', %s)" % (field_name, tzname_sql)


class ReviewerExcerpt:
    def _convert_field_to_tz(self, field_name, tzname):
        if settings.USE_TZ and self.connection.timezone_name != tzname:
            field_name = "CONVERT_TZ(%s, '%s', '%s')" % (field_name, self.connection.timezone_name, tzname)
        return field_name


class IssueOnly:
    def _convert_field_to_tz(self, field_name, tzname):
        if not settings.USE_TZ:
            return field_name
        if self.connection.timezone_name == tzname:
            return field_name
        return "CONVERT_TZ(%s, '%s', '%s')" % (field_name, self.connection.timezone_name, tzname)
