from datetime import datetime, time, timezone

from app.security import get_local_timezone, normalize_dt

DATETIME_DISPLAY_FORMAT = "%d.%m.%Y %H:%M"
DATE_DISPLAY_FORMAT = "%d.%m.%Y"


def format_local_datetime(dt: datetime) -> str:
    local_dt = normalize_dt(dt).astimezone(timezone.utc).astimezone(get_local_timezone())
    return local_dt.strftime(DATETIME_DISPLAY_FORMAT)


def format_local_date(dt: datetime) -> str:
    local_dt = normalize_dt(dt).astimezone(timezone.utc).astimezone(get_local_timezone())
    return local_dt.strftime(DATE_DISPLAY_FORMAT)


def end_of_local_day_utc(dt: datetime) -> datetime:
    tz = get_local_timezone()
    local_dt = normalize_dt(dt).astimezone(timezone.utc).astimezone(tz)
    end_of_day_local = datetime.combine(local_dt.date(), time.max, tzinfo=tz)
    return end_of_day_local.astimezone(timezone.utc)
