"""Pure condition logic (no I/O), shared by the engine and tests."""

import re
from typing import Any

HORIZONTAL = {"horizontalStraightLine", "horizontalRayLine", "horizontalSegment", "priceLine"}
TWO_POINT = {"line", "segment", "rayLine", "straightLine"}
BOUNDED = {"line", "segment"}  # finite lines: no level outside their two points


def check_level(op: str, prev_price: float | None, prev_level: float | None, price: float | None,
                level: float | None) -> bool:
    """Compare price against a (possibly moving) level."""
    if price is None or level is None:
        return False
    if op == "greater_than":
        return price > level
    if op == "less_than":
        return price < level
    if prev_price is None or prev_level is None:
        return False
    before, now = prev_price - prev_level, price - level
    up = before < 0 <= now
    down = before > 0 >= now
    if op == "crossing_up":
        return up
    if op == "crossing_down":
        return down
    return up or down


def drawing_level(kind: str, points: list[dict[str, Any]], t: int) -> float | None:
    """Price of a line drawing at time `t` (ms). None if the drawing does not span `t`."""
    if not points:
        return None
    if kind in HORIZONTAL:
        p0 = points[0]
        if kind == "horizontalRayLine" and p0.get("timestamp") and t < p0["timestamp"]:
            return None
        if kind == "horizontalSegment" and len(points) > 1:
            lo, hi = sorted((points[0].get("timestamp") or 0, points[1].get("timestamp") or 0))
            if not lo <= t <= hi:
                return None
        return p0.get("value")
    if kind in TWO_POINT and len(points) >= 2:
        (t0, v0), (t1, v1) = ((p.get("timestamp"), p.get("value")) for p in points[:2])
        if None in (t0, v0, t1, v1) or t0 == t1:
            return None
        if kind in BOUNDED and not min(t0, t1) <= t <= max(t0, t1):
            return None
        if kind == "rayLine" and (t - t0) * (t1 - t0) < 0:
            return None
        return v0 + (v1 - v0) * (t - t0) / (t1 - t0)
    return None


def check_change(op: str, closes: list[float], bars: int, pct: float) -> bool:
    if len(closes) <= bars:
        return False
    base, cur = closes[-1 - bars], closes[-1]
    if not base:
        return False
    change = (cur - base) / base * 100
    if op == "up":
        return change >= pct
    if op == "down":
        return change <= -pct
    return abs(change) >= pct


_PLACEHOLDER = re.compile(r"\{\{\s*([a-zA-Z_]+)\s*\}\}")


def render(template: str, values: dict[str, Any]) -> str:
    def sub(m: re.Match[str]) -> str:
        v = values.get(m.group(1).lower())
        return m.group(0) if v is None else str(v)

    return _PLACEHOLDER.sub(sub, template)


def describe(kind: str, op: str, value: float | None, bars: int | None) -> str:
    words = {
        "crossing": "crossing", "crossing_up": "crossing up", "crossing_down": "crossing down",
        "greater_than": "greater than", "less_than": "less than",
        "up": "up", "down": "down", "either": "moving",
    }
    w = words.get(op, op)
    if kind == "price":
        return f"price {w} {value:g}" if value is not None else f"price {w}"
    if kind == "drawing":
        return f"price {w} drawing"
    if kind == "change":
        return f"{w} {value:g}% in {bars} bars" if value is not None else w
    return "script condition"
