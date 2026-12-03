"""Calendar built-ins: hour()/minute()/dayofweek()... with a timezone, timestamp(), runtime.error()."""

import re
from datetime import UTC, datetime, timedelta, timezone, tzinfo
from functools import lru_cache
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.features.scripts.pinelite.builtins import CONSTANTS, Ctx, builtin
from app.features.scripts.pinelite.errors import PineError

CONSTANTS.update({
    "dayofweek.sunday": 1, "dayofweek.monday": 2, "dayofweek.tuesday": 3, "dayofweek.wednesday": 4,
    "dayofweek.thursday": 5, "dayofweek.friday": 6, "dayofweek.saturday": 7,
    # Charts here are always standard candles.
    "chart.is_standard": True, "chart.is_heikinashi": False, "chart.is_renko": False,
    "chart.is_linebreak": False, "chart.is_kagi": False, "chart.is_pnf": False, "chart.is_range": False,
    "syminfo.timezone": "UTC",
})

_OFFSET_RE = re.compile(r"^(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$", re.IGNORECASE)


@lru_cache(maxsize=64)
def parse_timezone(name: Any) -> tzinfo:
    """IANA names ("America/New_York") or offsets ("UTC+8", "GMT-05:30")."""
    if name is None or name == "":
        return UTC
    text = str(name).strip()
    if text.upper() in ("UTC", "GMT", "Z"):
        return UTC
    m = _OFFSET_RE.match(text)
    if m:
        sign = 1 if m.group(1) == "+" else -1
        return timezone(sign * timedelta(hours=int(m.group(2)), minutes=int(m.group(3) or 0)))
    try:
        return ZoneInfo(text)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise PineError(f"unknown timezone {text!r}") from exc


def _local(t: Any, tz: Any) -> datetime | None:
    if t is None:
        return None
    return datetime.fromtimestamp(t / 1000, UTC).astimezone(parse_timezone(tz))


def _part(getter: Any) -> Any:
    def fn(c: Ctx, time: Any, timezone: Any = None) -> Any:
        dt = _local(time, timezone)
        return None if dt is None else getter(dt)

    return fn


_PARTS = {
    "year": lambda d: d.year,
    "month": lambda d: d.month,
    "dayofmonth": lambda d: d.day,
    "dayofweek": lambda d: d.isoweekday() % 7 + 1,  # Sunday = 1
    "hour": lambda d: d.hour,
    "minute": lambda d: d.minute,
    "second": lambda d: d.second,
    "weekofyear": lambda d: d.isocalendar().week,
}
for _name, _getter in _PARTS.items():
    builtin(_name)(_part(_getter))


def _ms(dt: datetime) -> int:
    return int(dt.astimezone(UTC).timestamp() * 1000)


_DATE_FORMATS = ("%d %b %Y %H:%M:%S %z", "%d %b %Y %H:%M %z", "%d %b %Y %H:%M", "%d %b %Y", "%b %d %Y %H:%M %z")


def _parse_date(text: str) -> datetime:
    text = text.strip()
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        pass
    plain = text.replace("GMT", "").replace("UTC", "").strip()  # "+0000" alone is enough for %z
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(plain, fmt)
        except ValueError:
            continue
    raise PineError(f"cannot parse date {text!r}; use e.g. \"2024-01-31T09:30:00+00:00\" or \"31 Jan 2024 09:30 +0000\"")


@builtin("timestamp")
def timestamp(c: Ctx, *args: Any, **kwargs: Any) -> Any:
    """timestamp(dateString) | timestamp(year, month, day, hour, minute, second)
    | timestamp(timezone, year, month, day, hour, minute, second). Out-of-range days/hours roll over."""
    if len(args) == 1 and isinstance(args[0], str) and not kwargs:
        dt = _parse_date(args[0])
        return _ms(dt if dt.tzinfo else dt.replace(tzinfo=UTC))
    tz: Any = None
    if args and isinstance(args[0], str):
        tz, args = args[0], args[1:]
    tz = kwargs.pop("timezone", tz)
    names = ("year", "month", "day", "hour", "minute", "second")
    values = dict(zip(names, args, strict=False))
    values.update({k: v for k, v in kwargs.items() if k in names})
    if any(values.get(k) is None for k in ("year", "month", "day")):
        return None
    if any(v is None for v in values.values()):
        return None
    year, month = int(values["year"]), int(values["month"])
    year += (month - 1) // 12
    month = (month - 1) % 12 + 1
    base = datetime(year, month, 1, tzinfo=parse_timezone(tz))
    # Wall-clock arithmetic, then the zone's offset for the resulting local time (Pine semantics).
    dt = base + timedelta(
        days=int(values["day"]) - 1, hours=int(values.get("hour", 0)),
        minutes=int(values.get("minute", 0)), seconds=int(values.get("second", 0)),
    )
    return _ms(dt)


@builtin("runtime.error")
def runtime_error(c: Ctx, message: Any) -> None:
    raise PineError(str(message))


# ---- time(timeframe, session, timezone) ------------------------------------------------------------

_RANGE_RE = re.compile(r"^(\d{2})(\d{2})-(\d{2})(\d{2})$")


@lru_cache(maxsize=64)
def parse_session(spec: str) -> tuple[tuple[tuple[int, int], ...], frozenset[int]] | None:
    """"0930-1600", "0930-1200,1300-1600:23456", "2200-0200" (overnight) or "24x7".
    Returns ((start_min, end_min), ...) and the Pine weekdays (1 = Sunday) the sessions start on."""
    text = spec.strip().replace(" ", "")
    if text in ("", "24x7", "0000-0000"):
        return None  # always in session
    ranges_part, _, days_part = text.partition(":")
    days = frozenset(int(d) for d in days_part if d in "1234567") if days_part else frozenset(range(1, 8))
    ranges = []
    for part in ranges_part.split(","):
        m = _RANGE_RE.match(part)
        if not m:
            raise PineError(f"invalid session {spec!r}; expected e.g. \"0930-1600\" or \"0930-1600:23456\"")
        h1, m1, h2, m2 = (int(g) for g in m.groups())
        ranges.append((h1 * 60 + m1, h2 * 60 + m2))
    return tuple(ranges), days


def in_session(t: int, spec: str, tz: Any) -> bool:
    parsed = parse_session(spec)
    if parsed is None:
        return True
    ranges, days = parsed
    dt = _local(t, tz)
    assert dt is not None
    minute = dt.hour * 60 + dt.minute
    weekday = dt.isoweekday() % 7 + 1
    prev_weekday = (weekday - 2) % 7 + 1
    for start, end in ranges:
        if start < end:
            hit = start <= minute < end and weekday in days
        elif start == end:  # a full 24h session
            hit = weekday in days
        else:  # overnight: the evening part counts for today, the part after midnight for the day before
            hit = (minute >= start and weekday in days) or (minute < end and prev_weekday in days)
        if hit:
            return True
    return False


def _bucket(c: Ctx, t: int, timeframe: Any, tz: Any) -> tuple[int, int]:
    """Open time of the `timeframe` bar containing chart bar time `t`, and that bar's length in ms."""
    from app.features.market.providers.base import TIMEFRAMES
    from app.features.scripts.pinelite.runtime import PINE_TF

    chart_ms = c.rt._tf_ms()
    tf = str(timeframe or "")
    if tf in ("", c.rt.consts.get("timeframe.period")):
        return t, chart_ms
    key = PINE_TF.get(tf, PINE_TF.get(tf.upper(), tf))
    if key in ("1M", "M"):
        dt = _local(t, tz)
        assert dt is not None
        start = dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        nxt = (start + timedelta(days=32)).replace(day=1)
        return _ms(start), _ms(nxt) - _ms(start)
    step = TIMEFRAMES.get(key)
    if step is None:
        raise PineError(f"unsupported timeframe {timeframe!r} in time()")
    if step <= chart_ms:
        return t, chart_ms
    if step >= 86_400_000:
        dt = _local(t, tz)
        assert dt is not None
        day = dt.replace(hour=0, minute=0, second=0, microsecond=0)
        if step >= 7 * 86_400_000:
            day -= timedelta(days=dt.weekday())  # weeks start on Monday
        return _ms(day), step
    return t - t % step, step


def _session_time(close: bool) -> Any:
    def fn(c: Ctx, timeframe: Any = None, session: Any = None, timezone: Any = None, bars_back: Any = None) -> Any:
        t = c.rt.series["time"][c.bar]
        tz = timezone if timezone not in (None, "") else c.rt.consts.get("syminfo.timezone", "UTC")
        if session not in (None, "") and not in_session(t, str(session), tz):
            return None
        start, length = _bucket(c, t, timeframe, tz)
        return start + length if close else start

    return fn


builtin("time")(_session_time(close=False))
builtin("time_close")(_session_time(close=True))
