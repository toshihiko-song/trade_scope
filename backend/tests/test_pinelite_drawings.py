"""box.*, label.*, time() sessions and str.tostring(format.mintick)."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from app.features.scripts.pinelite.builtins.time import in_session
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import BarData, run_script

HOUR = 3_600_000
DAY0 = int(datetime(2026, 1, 5, tzinfo=UTC).timestamp() * 1000)  # a Monday, UTC midnight


def hourly(n: int, start: int = DAY0) -> BarData:
    t = [start + i * HOUR for i in range(n)]
    close = [100.0 + (i % 7) for i in range(n)]
    return BarData(t, close, [c + 1.25 for c in close], [c - 0.5 for c in close], close, [1.0] * n)


def run(src: str, data: BarData, **kw) -> dict:
    return run_script(src, data, symbol="FAKE:X", timeframe="1h", **kw)


def utc(day: int, hour: int, minute: int = 0) -> int:
    return int(datetime(2026, 1, day, hour, minute, tzinfo=UTC).timestamp() * 1000)


def test_session_matching() -> None:
    assert in_session(utc(5, 9), "0900-1500", "UTC")
    assert not in_session(utc(5, 15), "0900-1500", "UTC")  # end is exclusive
    assert in_session(utc(5, 0), "0900-1500", "Asia/Tokyo")  # 09:00 in Tokyo
    assert in_session(utc(5, 23), "2200-0200", "UTC") and in_session(utc(6, 1), "2200-0200", "UTC")
    assert not in_session(utc(5, 3), "2200-0200", "UTC")
    assert in_session(utc(5, 10), "0900-1500:23456", "UTC")  # Monday
    assert not in_session(utc(4, 10), "0900-1500:23456", "UTC")  # Sunday
    assert in_session(utc(4, 3), "24x7", "UTC")
    with pytest.raises(PineError):
        in_session(utc(5, 3), "9-15", "UTC")


def test_time_with_session_is_na_outside() -> None:
    r = run('indicator("t")\nplot(na(time(timeframe.period, "0200-0500")) ? 0 : 1)\n'
            'plot(time("D"))', hourly(30))
    assert r["plots"][0]["values"][:7] == [0, 0, 1, 1, 1, 0, 0]
    daily = r["plots"][1]["values"]
    assert daily[0] == DAY0 and daily[23] == DAY0 and daily[24] == DAY0 + 24 * HOUR


def test_box_and_label_lifecycle() -> None:
    src = """indicator("t", overlay=true, max_boxes_count=2)
var box b = na
var label l = na
if bar_index % 3 == 0
    b := box.new(bar_index, high, bar_index, low, bgcolor=color.new(color.blue, 80))
    l := label.new(bar_index, high, "x", style=label.style_label_up, yloc=yloc.abovebar)
else
    box.set_right(b, bar_index)
    box.set_top(b, math.max(box.get_top(b), high))
    label.set_text(l, str.tostring(high, format.mintick))
if bar_index == 10
    label.delete(l)
"""
    r = run(src, hourly(12))
    boxes, labels = r["boxes"], r["labels"]
    assert len(boxes) == 2  # max_boxes_count keeps the newest two
    assert [(b["t1"], b["t2"]) for b in boxes] == [(DAY0 + 6 * HOUR, DAY0 + 8 * HOUR), (DAY0 + 9 * HOUR, DAY0 + 11 * HOUR)]
    assert boxes[0]["top"] == max(hourly(12).high[6:9]) and boxes[0]["bgcolor"] == "#2962ff33"
    # Bar 9's label was deleted at bar 10; label_up + yloc.abovebar sits on the bar's high.
    assert len(labels) == 3 and labels[-1]["t"] == DAY0 + 6 * HOUR
    assert labels[-1]["text"] == "102.25" and labels[-1]["y"] == hourly(12).high[6]


def test_users_trading_sessions_script() -> None:
    src = (Path(__file__).parent / "scripts" / "trading_sessions_ranges.pine").read_text()
    r = run(src, hourly(24 * 4))
    assert r["meta"]["shortTitle"] == "Session Ranges"
    assert len(r["boxes"]) == 12 and len(r["labels"]) == 12  # 3 sessions x 4 days
    first = r["boxes"][0]
    assert first["t1"] == DAY0 and first["t2"] == DAY0 + 5 * HOUR  # Tokyo 09:00-15:00 = 00:00-06:00 UTC
    london = r["boxes"][1]
    assert london["t1"] == DAY0 + 8 * HOUR and london["t2"] == DAY0 + 16 * HOUR  # 08:00-16:30 GMT
    ny = r["boxes"][2]
    assert ny["t1"] == DAY0 + 15 * HOUR  # 09:30 New York = 14:30 UTC; the first hourly bar inside opens 15:00
    assert r["labels"][0]["text"].startswith("HIGH: ") and "\nLOW: " in r["labels"][0]["text"]
