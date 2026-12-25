"""Pure date logic. web/js/dates.js mirrors it, so change both together."""
import datetime as dt

_BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178]


def _jalali_year(jy):
    """(is_leap, Gregorian date of 1 Farvardin)"""
    gy, leap_j, jp, jump = jy + 621, -14, _BREAKS[0], 0
    for jm in _BREAKS[1:]:
        jump = jm - jp
        if jy < jm:
            break
        leap_j += jump // 33 * 8 + jump % 33 // 4
        jp = jm
    n = jy - jp
    leap_j += n // 33 * 8 + (n % 33 + 3) // 4
    if jump % 33 == 4 and jump - n == 4:
        leap_j += 1
    march = 20 + leap_j - (gy // 4 - (gy // 100 + 1) * 3 // 4 - 150)
    if jump - n < 6:
        n = n - jump + (jump + 4) // 33 * 33
    leap = ((n + 1) % 33 - 1) % 4
    return leap == 0, dt.date(gy, 3, march)


def from_jalali(y, m, d):
    leap, start = _jalali_year(y)
    if m == 12 and d == 30 and not leap:
        d = 29
    return start + dt.timedelta(days=(m - 1) * 31 - max(0, m - 7) + d - 1)


def to_jalali(g: dt.date):
    y = g.year - 621
    start = _jalali_year(y)[1]
    if g < start:
        y -= 1
        start = _jalali_year(y)[1]
    n = (g - start).days
    return (y, n // 31 + 1, n % 31 + 1) if n < 186 else (y, (n - 186) // 30 + 7, (n - 186) % 30 + 1)


def next_occurrence(event: dict, today: dt.date):
    """Next date of an event, or None when a one-off event is over."""
    d = dt.date.fromisoformat(event["date"])
    if event.get("repeat") == "none" or d >= today:
        return d if d >= today else None
    if event.get("cal") == "j":
        _, m, day = to_jalali(d)
        y = to_jalali(today)[0]
        return next(o for o in (from_jalali(y, m, day), from_jalali(y + 1, m, day)) if o >= today)

    def at(year):
        return dt.date(year, 2, 28) if (d.month, d.day) == (2, 29) and not _leap(year) else d.replace(year=year)

    o = at(today.year)
    return o if o >= today else at(today.year + 1)


def _leap(y):
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def cycle_phase(cycle: dict, today: dt.date):
    """(day of cycle, length, phase key). Ovulation is counted back from the next period."""
    length = min(45, max(21, int(cycle.get("len") or 28)))
    start = dt.date.fromisoformat(cycle["start"])
    if cycle.get("lh") and 5 <= (tested := (dt.date.fromisoformat(cycle["lh"]) - start).days) <= 40:  # ovulation is a day after the positive test
        length = min(45, max(21, tested + 16))
    gap = (today - start).days
    day = gap % length + 1
    ov = length - 14
    per = min(10, max(2, int(cycle.get("per") or 5)))
    if cycle.get("end") and 0 <= gap < length:  # this period has already ended
        per = min(10, max(1, (dt.date.fromisoformat(cycle["end"]) - start).days + 1))
    key = ("period" if day <= per else "follicular" if day < ov else "ovulation" if day <= ov + 2
           else "luteal" if day <= length - 5 else "pms")
    return day, length, key


def phase_starts_today(cycle: dict, today: dt.date):
    """What is worth a message today: "ovulation", "pms" (from tomorrow), "near" (two days before the period) or "period" (expected today)."""
    if cycle.get("mode") == "preg":
        return None
    day, length, _ = cycle_phase(cycle, today)
    if day == 1 and today <= dt.date.fromisoformat(cycle["start"]):
        return None  # logged by hand: the partner has been told already
    return {length - 14: "ovulation", length - 5: "pms", length - 1: "near", 1: "period"}.get(day)


def pregnancy_week(due: str, today: dt.date):
    """The week that is running (1 to 43), counted back from the due date: 40 weeks."""
    return min(43, max(1, (280 - (dt.date.fromisoformat(due) - today).days) // 7 + 1))
