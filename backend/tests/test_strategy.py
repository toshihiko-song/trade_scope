"""Broker emulator: fills, sizing, commissions, brackets and reversals for strategy() scripts."""

import pytest

from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import BarData, run_script

HOUR = 3_600_000


def bars(*ohlc: tuple[float, float, float, float]) -> BarData:
    t = [i * HOUR for i in range(len(ohlc))]
    return BarData(t, [b[0] for b in ohlc], [b[1] for b in ohlc], [b[2] for b in ohlc], [b[3] for b in ohlc],
                   [1.0] * len(ohlc))


FLAT = [(100.0, 101.0, 99.0, 100.0)] * 3


def run(body: str, data: BarData, header: str = 'strategy("t")', **kw) -> dict:
    return run_script(f"{header}\n{body}", data, symbol="FAKE:X", timeframe="1h", **kw)["strategy"]


def closed(report: dict) -> list[dict]:
    return [t for t in report["trades"] if not t["open"]]


def test_market_entry_fills_at_next_open_and_close_at_the_open_after() -> None:
    data = bars((100, 101, 99, 100), (102, 104, 101, 103), (105, 106, 104, 105), (107, 108, 106, 107))
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'if bar_index == 1\n    strategy.close("L")', data)
    [t] = closed(r)
    assert (t["entryPrice"], t["entryBar"], t["exitPrice"], t["exitBar"]) == (102, 1, 105, 2)
    assert t["pnl"] == pytest.approx(3.0)
    assert r["equity"][-1] == pytest.approx(1_000_003.0)


def test_process_orders_on_close_and_immediate_close_fill_at_the_bar_close() -> None:
    data = bars((100, 101, 99, 100.5), (102, 104, 101, 103), (105, 106, 104, 105))
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'if bar_index == 1\n    strategy.close("L", immediately=true)', data,
            header='strategy("t", process_orders_on_close=true)')
    [t] = closed(r)
    assert (t["entryPrice"], t["exitPrice"], t["exitBar"]) == (100.5, 103, 1)


def test_stop_entry_fills_at_the_stop_or_at_a_gapped_open() -> None:
    data = bars((100, 101, 99, 100), (100, 106, 99, 104), (104, 105, 103, 104))
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long, stop=103)', data)
    assert r["trades"][0]["entryPrice"] == 103
    gap = bars((100, 101, 99, 100), (110, 112, 109, 111), (111, 112, 110, 111))
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long, stop=103)', gap)
    assert r["trades"][0]["entryPrice"] == 110


def test_bracket_follows_the_intrabar_path() -> None:
    # Open is nearer the high, so the path is open → high → low: the take-profit fills first.
    data = bars((100, 101, 99, 100), (100, 103, 95, 98), (98, 99, 97, 98))
    body = ('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'strategy.exit("X", "L", stop=96, limit=102.5)')
    [t] = closed(run(body, data))
    assert (t["exitPrice"], t["exitId"], t["exitBar"]) == (102.5, "X", 1)
    # Open nearer the low: open → low → high, so the stop fills first.
    data = bars((100, 101, 99, 100), (100, 103, 99.5, 101), (101, 102, 100, 101))
    body2 = ('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
             'strategy.exit("X", "L", stop=99.8, limit=102.5)')
    [t] = closed(run(body2, data))
    assert t["exitPrice"] == 99.8


def test_exit_can_fill_on_the_entry_bar() -> None:
    data = bars((100, 101, 99, 100), (100, 100.5, 94, 95), (95, 96, 94, 95))
    body = ('if bar_index == 0\n    strategy.entry("L", strategy.long, stop=100.2)\n'
            '    strategy.exit("SL", "L", stop=97)')
    [t] = closed(run(body, data))
    assert (t["entryPrice"], t["exitPrice"], t["entryBar"], t["exitBar"]) == (100.2, 97, 1, 1)


def test_opposite_entry_reverses_and_pyramiding_limits_same_side_entries() -> None:
    data = bars(*[(100 + i, 101 + i, 99 + i, 100 + i) for i in range(6)])
    body = ('if bar_index <= 2\n    strategy.entry("L" + str.tostring(bar_index), strategy.long)\n'
            'if bar_index == 3\n    strategy.entry("S", strategy.short)')
    r = run(body, data)
    trades = r["trades"]
    assert [t["entryId"] for t in trades] == ["L0", "S"]  # L1, L2 rejected (pyramiding 0)
    assert trades[0]["exitId"] == "S" and trades[0]["exitPrice"] == 104
    assert trades[1]["direction"] == "short" and trades[1]["open"]
    r = run(body, data, header='strategy("t", pyramiding=3)')
    assert [t["entryId"] for t in closed(r)] == ["L0", "L1", "L2"]


def test_percent_of_equity_sizing_and_percent_commission() -> None:
    data = bars((100, 101, 99, 100), (100, 111, 99, 110), (110, 111, 109, 110), (110, 111, 109, 110))
    header = ('strategy("t", initial_capital=10000, default_qty_type=strategy.percent_of_equity, '
              'default_qty_value=50, commission_type=strategy.commission.percent, commission_value=0.1)')
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'if bar_index == 1\n    strategy.close("L")', data, header=header)
    [t] = closed(r)
    assert t["qty"] == pytest.approx(50.0)  # 50% of 10,000 at 100
    fees = 50 * 100 * 0.001 + 50 * 110 * 0.001
    assert t["commission"] == pytest.approx(fees)
    assert t["pnl"] == pytest.approx(500 - fees)


def test_tester_overrides_win_over_the_script() -> None:
    data = bars((100, 101, 99, 100), (100, 111, 99, 110), (110, 111, 109, 110), (110, 111, 109, 110))
    r = run('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'if bar_index == 1\n    strategy.close("L")', data,
            strategy_overrides={"qtyType": "fixed", "qtyValue": 2, "initialCapital": 500})
    assert closed(r)[0]["qty"] == 2
    assert r["settings"]["initialCapital"] == 500


def test_position_variables_and_their_history() -> None:
    data = bars(*[(100.0, 101.0, 99.0, 100.0)] * 4)
    src = ('strategy("t")\nif bar_index == 0\n    strategy.entry("L", strategy.long, qty=3)\n'
           'plot(strategy.position_size)\nplot(strategy.position_size[1])')
    result = run_script(src, data, symbol="FAKE:X", timeframe="1h")
    assert result["plots"][0]["values"] == [0, 3, 3, 3]
    assert result["plots"][1]["values"] == [None, 0, 3, 3]


def test_trailing_stop_follows_the_high() -> None:
    # Prices quote one decimal, so mintick is 0.1 and trail_offset=40 ticks is 4.0.
    # Bar 1 activates the trail at 105 and peaks at 110 (stop 106); bar 2 falls through 106.
    data = bars((100, 100.5, 99.5, 100), (100, 110, 99.9, 109), (109, 109.5, 104, 105), (105, 106, 104, 105))
    body = ('if bar_index == 0\n    strategy.entry("L", strategy.long)\n'
            'strategy.exit("T", "L", trail_price=105, trail_offset=40)')
    [t] = closed(run(body, data))
    assert (t["exitId"], t["exitBar"]) == ("T", 2)
    assert t["exitPrice"] == pytest.approx(106.0)


def test_orders_before_active_from_are_ignored() -> None:
    data = bars(*[(100.0 + i, 101.0 + i, 99.0 + i, 100.0 + i) for i in range(6)])
    body = 'if bar_index % 2 == 0\n    strategy.entry("L", strategy.long)\nelse\n    strategy.close("L")'
    r = run(body, data, strategy_from=3 * HOUR)
    assert all(t["entryBar"] >= 3 for t in r["trades"])
    assert r["equity"][:3] == [None, None, None]


def test_strategy_calls_need_a_strategy_declaration() -> None:
    with pytest.raises(PineError, match="strategy\\(\\) declaration"):
        run_script('indicator("t")\nstrategy.entry("L", strategy.long)', bars(*FLAT), symbol="FAKE:X")


def test_oca_cancel_group_lets_only_one_breakout_fill() -> None:
    # Both stops are inside the bar's range; the path (open → high first) hits the long stop first.
    data = bars((100, 101, 99, 100), (100, 103, 96, 97), (97, 98, 96, 97))
    body = ('if bar_index == 0\n'
            '    strategy.entry("L", strategy.long, stop=102, oca_name="bo", oca_type=strategy.oca.cancel)\n'
            '    strategy.entry("S", strategy.short, stop=98, oca_name="bo", oca_type=strategy.oca.cancel)')
    trades = run(body, data)["trades"]
    assert [(t["entryId"], t["entryPrice"]) for t in trades] == [("L", 102)]


def test_turtle_strategy_conversion_runs_and_trades() -> None:
    from pathlib import Path

    from app.features.market.providers.base import resample
    from tests.conftest import to_bardata
    from tests.test_pinelite_v6 import SYMBOL, hourly

    src = (Path(__file__).parent / "scripts" / "turtle_breakout_strategy.pine").read_text()
    h = hourly(24 * 90)
    result = run_script(src, to_bardata(h), symbol=SYMBOL, timeframe="1h",
                        security={(SYMBOL, "1d"): to_bardata(resample(h, "1d"))})
    report = result["strategy"]
    assert result["meta"]["kind"] == "strategy"
    assert report["trades"], "expected the breakout rules to trade on 90 days of data"
    assert {t["entryComment"] for t in report["trades"]} <= {"Breakout", "Re-entry"}
