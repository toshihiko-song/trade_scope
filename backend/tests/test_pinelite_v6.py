"""request.security, calendar/timezone functions, runtime.error and line drawings."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from app.features.market.providers.base import Bar, resample
from app.features.scripts.pinelite.builtins import BUILTINS
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import MissingSecurityData, run_script
from tests.conftest import HOUR, make_bars, to_bardata

DAY = 24 * HOUR
T0 = 19_676 * DAY  # midnight UTC, so hourly bars group cleanly into days
SYMBOL = "FAKE:ABC"


def hourly(n: int = 24 * 30) -> list[Bar]:
    return [Bar(T0 + i * HOUR, b.open, b.high, b.low, b.close, b.volume) for i, b in enumerate(make_bars(n))]


def run_with_daily(src: str, bars: list[Bar] | None = None) -> tuple[dict, list[Bar], list[Bar]]:
    h = bars or hourly()
    d = resample(h, "1d")
    result = run_script(src, to_bardata(h), symbol=SYMBOL, timeframe="1h",
                        security={(SYMBOL, "1d"): to_bardata(d)})
    return result, h, d


def plot_values(result: dict, index: int = 0) -> list:
    return result["plots"][index]["values"]


# ---- request.security ------------------------------------------------------------------------


def test_security_lookahead_on_uses_the_containing_daily_bar() -> None:
    src = 'indicator("t")\nx = request.security(syminfo.tickerid, "D", close, lookahead=barmerge.lookahead_on)\nplot(x)'
    result, h, d = run_with_daily(src)
    values = plot_values(result)
    for i in range(len(h)):
        assert values[i] == d[i // 24].close


def test_security_without_lookahead_only_sees_closed_daily_bars() -> None:
    src = 'indicator("t")\nplot(request.security(syminfo.tickerid, "1D", close))'
    result, h, d = run_with_daily(src)
    values = plot_values(result)
    for i in range(len(h)):
        day, last_hour = i // 24, i % 24 == 23
        expected = d[day].close if last_hour else (d[day - 1].close if day > 0 else None)
        assert values[i] == expected


def test_security_tuple_with_history_and_ta() -> None:
    src = """indicator("t")
n = input.int(3)
[hi, rng] = request.security(syminfo.tickerid, "D", [ta.highest(high[1], n), (high - low)[1]], lookahead=barmerge.lookahead_on)
plot(hi)
plot(rng)"""
    result, h, d = run_with_daily(src)
    hi, rng = plot_values(result, 0), plot_values(result, 1)
    for i in range(24 * 4, len(h)):
        j = i // 24
        assert hi[i] == pytest.approx(max(b.high for b in d[j - 3 : j]))
        assert rng[i] == pytest.approx(d[j - 1].high - d[j - 1].low)


def test_security_gaps_on_returns_na_between_new_values() -> None:
    src = ('indicator("t")\nplot(request.security(syminfo.tickerid, "D", close, '
           'gaps=barmerge.gaps_on, lookahead=barmerge.lookahead_on))')
    result, _, _ = run_with_daily(src)
    values = plot_values(result)
    assert all((v is not None) == (i % 24 == 0) for i, v in enumerate(values))


def test_security_same_timeframe_needs_no_extra_data() -> None:
    src = 'indicator("t")\nplot(request.security(syminfo.tickerid, timeframe.period, close))'
    bars = hourly(50)
    result = run_script(src, to_bardata(bars), symbol=SYMBOL, timeframe="1h")
    assert plot_values(result) == [b.close for b in bars]


def test_security_asks_for_missing_data() -> None:
    src = 'indicator("t")\nplot(request.security("FAKE:XYZ", "240", close))'
    with pytest.raises(MissingSecurityData) as info:
        run_script(src, to_bardata(hourly(50)), symbol=SYMBOL, timeframe="1h")
    assert (info.value.symbol, info.value.timeframe) == ("FAKE:XYZ", "4h")


@pytest.mark.parametrize(("tf", "message"), [("5", "lower timeframe"), ("M", "not supported")])
def test_security_rejects_unsupported_timeframes(tf: str, message: str) -> None:
    src = f'indicator("t")\nplot(request.security(syminfo.tickerid, "{tf}", close))'
    with pytest.raises(PineError, match=message):
        run_script(src, to_bardata(hourly(50)), symbol=SYMBOL, timeframe="1h")


# ---- calendar --------------------------------------------------------------------------------


def ms(*args: int) -> int:
    return int(datetime(*args, tzinfo=UTC).timestamp() * 1000)


def call(name: str, *args: object) -> object:
    return BUILTINS[name](None, *args)


def test_time_parts_respect_timezones_and_dst() -> None:
    assert call("hour", ms(2024, 7, 1, 12), "America/New_York") == 8  # EDT
    assert call("hour", ms(2024, 1, 15, 12), "America/New_York") == 7  # EST
    assert call("hour", ms(2024, 1, 15, 20), "UTC+8") == 4
    assert call("minute", ms(2024, 1, 15, 20, 45), "GMT+05:30") == 15
    assert call("dayofweek", ms(2024, 6, 30, 12)) == 1  # Sunday
    assert call("dayofmonth", ms(2024, 1, 1, 2), "America/New_York") == 31


def test_timestamp_overloads_and_rollover() -> None:
    assert call("timestamp", "America/New_York", 2024, 3, 10, 16, 30) == ms(2024, 3, 10, 20, 30)
    assert call("timestamp", "UTC", 2024, 1, 32, 0, 0) == ms(2024, 2, 1)
    assert call("timestamp", 2024, 12, 31, 23, 59 + 2) == ms(2025, 1, 1, 0, 1)
    assert call("timestamp", "2024-01-31T09:30:00+00:00") == ms(2024, 1, 31, 9, 30)
    assert call("timestamp", "31 Jan 2024 09:30 +0000") == ms(2024, 1, 31, 9, 30)
    assert call("timestamp", "UTC", 2024, None, 1) is None


def test_unknown_timezone_is_an_error() -> None:
    with pytest.raises(PineError, match="unknown timezone"):
        call("hour", ms(2024, 1, 1), "Mars/Olympus")


# ---- runtime.error and lines ----------------------------------------------------------------


def test_runtime_error_reports_the_call_site() -> None:
    src = 'indicator("t")\nif bar_index == 5\n    runtime.error("stop here")\nplot(close)'
    with pytest.raises(PineError) as info:
        run_script(src, to_bardata(hourly(20)))
    assert "stop here" in str(info.value)
    assert info.value.line == 3


def test_chart_is_standard() -> None:
    src = 'indicator("t")\nif not chart.is_standard\n    runtime.error("no")\nplot(close)'
    run_script(src, to_bardata(hourly(5)))


def test_lines_respect_max_lines_count_and_setters() -> None:
    src = """indicator("t", overlay=true, max_lines_count=3)
l = line.new(bar_index - 1, low, bar_index, high, color=color.red, style=line.style_dashed, width=2)
line.set_y2(l, 42)
if bar_index == 0
    line.delete(l)"""
    bars = hourly(10)
    result = run_script(src, to_bardata(bars))
    lines = result["lines"]
    assert [ln["t2"] for ln in lines] == [b.time for b in bars[-3:]]
    assert all(ln["y2"] == 42 and ln["style"] == "dashed" and ln["width"] == 2 for ln in lines)
    assert lines[0]["t1"] == bars[-4].time


def test_line_with_bar_time_xloc() -> None:
    src = 'indicator("t")\nif barstate.islast\n    line.new(time[5], close[5], time, close, xloc=xloc.bar_time)'
    bars = hourly(10)
    (line,) = run_script(src, to_bardata(bars))["lines"]
    assert (line["t1"], line["t2"]) == (bars[-6].time, bars[-1].time)


# ---- a full real-world v6 script --------------------------------------------------------------


def test_turtle_breakout_script_runs() -> None:
    src = (Path(__file__).parent / "scripts" / "turtle_breakout.pine").read_text()
    result, _, _ = run_with_daily(src, hourly(24 * 60))
    titles = [p["title"] for p in result["plots"]]
    assert titles[:2] == ["Long Entry Band", "Short Entry Band"]
    assert result["meta"]["shortTitle"] == "Turtle Breakout"
    assert {a["title"] for a in result["alertconditions"]} >= {"Long Entry", "Signal Exit"}
    band = plot_values(result, 0)
    assert any(v is not None for v in band)


def test_turtle_breakout_refuses_daily_chart_with_schedule() -> None:
    src = (Path(__file__).parent / "scripts" / "turtle_breakout.pine").read_text()
    with pytest.raises(PineError, match="Disable scheduled daily close"):
        run_script(src, to_bardata(resample(hourly(), "1d")), symbol=SYMBOL, timeframe="1d")
