"""
US equity market calendar (NYSE / Nasdaq).

Pure standard-library implementation — no network, no third-party tz database
beyond `zoneinfo` (with the `tzdata` wheel as a fallback on slim images).

Covers:
  * regular session 09:30–16:00 ET, pre-market 04:00–09:30, after-hours 16:00–20:00
  * the ten full-day exchange holidays, including weekend observance rules
  * the three recurring 13:00 ET early closes
  * "what happens next" (next open / close) so the UI can show a countdown
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from functools import lru_cache
from typing import Optional
from zoneinfo import ZoneInfo

EASTERN = ZoneInfo("America/New_York")

PRE_OPEN = time(4, 0)
OPEN = time(9, 30)
CLOSE = time(16, 0)
EARLY_CLOSE = time(13, 0)
POST_CLOSE = time(20, 0)


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """n-th (1-based) given weekday (Mon=0) of a month."""
    d = date(year, month, 1)
    d += timedelta(days=(weekday - d.weekday()) % 7)
    return d + timedelta(weeks=n - 1)


def _last_weekday(year: int, month: int, weekday: int) -> date:
    d = date(year + (month == 12), (month % 12) + 1, 1) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() - weekday) % 7)


def _easter(year: int) -> date:
    """Anonymous Gregorian algorithm."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def _observed(d: date, *, saturday_shifts: bool = True) -> Optional[date]:
    """Exchange observance: Sunday → Monday, Saturday → Friday."""
    if d.weekday() == 6:
        return d + timedelta(days=1)
    if d.weekday() == 5:
        return d - timedelta(days=1) if saturday_shifts else None
    return d


@lru_cache(maxsize=16)
def holidays(year: int) -> dict[date, str]:
    """Full-day market holidays for a calendar year."""
    out: dict[date, str] = {}

    def add(d: Optional[date], name: str) -> None:
        if d is not None and d.year == year:
            out[d] = name

    # New Year's Day on a Saturday is NOT observed on the preceding Friday.
    add(_observed(date(year, 1, 1), saturday_shifts=False), "New Year's Day")
    add(_nth_weekday(year, 1, 0, 3), "Martin Luther King Jr. Day")
    add(_nth_weekday(year, 2, 0, 3), "Presidents' Day")
    add(_easter(year) - timedelta(days=2), "Good Friday")
    add(_last_weekday(year, 5, 0), "Memorial Day")
    add(_observed(date(year, 6, 19)), "Juneteenth")
    add(_observed(date(year, 7, 4)), "Independence Day")
    add(_nth_weekday(year, 9, 0, 1), "Labor Day")
    add(_nth_weekday(year, 11, 3, 4), "Thanksgiving Day")
    add(_observed(date(year, 12, 25)), "Christmas Day")
    return out


def holiday_name(d: date) -> Optional[str]:
    return holidays(d.year).get(d)


def is_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in holidays(d.year)


def close_time(d: date) -> time:
    """Regular close, or 13:00 on the recurring half days."""
    thanksgiving = _nth_weekday(d.year, 11, 3, 4)
    half_days = {
        thanksgiving + timedelta(days=1),   # day after Thanksgiving
        date(d.year, 12, 24),               # Christmas Eve
        date(d.year, 7, 3),                 # day before Independence Day
    }
    return EARLY_CLOSE if d in half_days else CLOSE


def _next_trading_day(d: date) -> date:
    d += timedelta(days=1)
    while not is_trading_day(d):
        d += timedelta(days=1)
    return d


def market_status(now: Optional[datetime] = None) -> dict:
    """Current session + the next open/close transition."""
    now_et = (now or datetime.now(EASTERN)).astimezone(EASTERN)
    today = now_et.date()
    t = now_et.time()
    trading_day = is_trading_day(today)
    closes_at = close_time(today)

    if trading_day and OPEN <= t < closes_at:
        status = "open"
    elif trading_day and PRE_OPEN <= t < OPEN:
        status = "pre-market"
    elif trading_day and closes_at <= t < POST_CLOSE:
        status = "after-hours"
    else:
        status = "closed"

    if status == "open":
        next_event = "close"
        next_at = datetime.combine(today, closes_at, EASTERN)
    else:
        next_event = "open"
        open_day = today if (trading_day and t < OPEN) else _next_trading_day(today)
        next_at = datetime.combine(open_day, OPEN, EASTERN)

    return {
        "status": status,
        "is_open": status == "open",
        "current_time_et": now_et.strftime("%Y-%m-%d %H:%M:%S ET"),
        "holiday": holiday_name(today),
        "early_close": trading_day and closes_at == EARLY_CLOSE,
        "next_event": next_event,
        "next_event_at": int(next_at.timestamp()),
        "seconds_to_next_event": max(0, int((next_at - now_et).total_seconds())),
    }
