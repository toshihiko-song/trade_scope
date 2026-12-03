"""ta.* built-ins against independent pandas reference implementations."""

import math

import numpy as np
import pandas as pd
import pytest

from app.features.scripts.pinelite.runtime import run_script
from tests.conftest import make_bars, to_bardata

BARS = make_bars(300)
DF = pd.DataFrame({"o": [b.open for b in BARS], "h": [b.high for b in BARS], "l": [b.low for b in BARS],
                   "c": [b.close for b in BARS], "v": [b.volume for b in BARS]})


def series(expr: str) -> list[float | None]:
    res = run_script(f'indicator("t")\nplot({expr})', to_bardata(BARS))
    return res["plots"][0]["values"]


def seeded_ewm(s: pd.Series, n: int, alpha: float) -> pd.Series:
    """SMA-seeded recursive average (Pine/TA-Lib convention)."""
    out = [np.nan] * len(s)
    vals = s.to_numpy()
    start = next(i for i in range(len(vals)) if not np.isnan(vals[i]))
    seed_at = start + n - 1
    out[seed_at] = vals[start : seed_at + 1].mean()
    for i in range(seed_at + 1, len(vals)):
        out[i] = alpha * vals[i] + (1 - alpha) * out[i - 1]
    return pd.Series(out)


def assert_close(actual: list[float | None], expected: pd.Series, tol: float = 1e-8) -> None:
    assert len(actual) == len(expected)
    for i, (a, e) in enumerate(zip(actual, expected, strict=True)):
        if e is None or (isinstance(e, float) and math.isnan(e)):
            assert a is None, f"bar {i}: expected na, got {a}"
        else:
            assert a is not None, f"bar {i}: expected {e}, got na"
            assert a == pytest.approx(e, rel=tol, abs=tol), f"bar {i}"


def test_sma() -> None:
    assert_close(series("ta.sma(close, 14)"), DF.c.rolling(14).mean())


def test_ema() -> None:
    assert_close(series("ta.ema(close, 10)"), seeded_ewm(DF.c, 10, 2 / 11))


def test_rma() -> None:
    assert_close(series("ta.rma(close, 7)"), seeded_ewm(DF.c, 7, 1 / 7))


def test_wma() -> None:
    w = np.arange(1, 9)
    expected = DF.c.rolling(8).apply(lambda x: (x * w).sum() / w.sum(), raw=True)
    assert_close(series("ta.wma(close, 8)"), expected)


def test_rsi() -> None:
    diff = DF.c.diff()
    up = seeded_ewm(diff.clip(lower=0), 14, 1 / 14)
    down = seeded_ewm((-diff).clip(lower=0), 14, 1 / 14)
    assert_close(series("ta.rsi(close, 14)"), 100 - 100 / (1 + up / down))


def test_atr() -> None:
    prev = DF.c.shift()
    tr = pd.concat([DF.h - DF.l, (DF.h - prev).abs(), (DF.l - prev).abs()], axis=1).max(axis=1)
    tr.iloc[0] = DF.h.iloc[0] - DF.l.iloc[0]
    assert_close(series("ta.atr(14)"), seeded_ewm(tr, 14, 1 / 14))


def test_stdev_and_bb() -> None:
    sd = DF.c.rolling(20).std(ddof=0)
    assert_close(series("ta.stdev(close, 20)"), sd)
    res = run_script('indicator("t")\n[b, u, l] = ta.bb(close, 20, 2)\nplot(u)\nplot(l)', to_bardata(BARS))
    basis = DF.c.rolling(20).mean()
    assert_close(res["plots"][0]["values"], basis + 2 * sd)
    assert_close(res["plots"][1]["values"], basis - 2 * sd)


def test_macd() -> None:
    res = run_script('indicator("t")\n[m, s, h] = ta.macd(close, 12, 26, 9)\nplot(m)\nplot(s)\nplot(h)',
                     to_bardata(BARS))
    line = seeded_ewm(DF.c, 12, 2 / 13) - seeded_ewm(DF.c, 26, 2 / 27)
    signal = seeded_ewm(line, 9, 0.2)
    assert_close(res["plots"][0]["values"], line)
    assert_close(res["plots"][1]["values"], signal)
    assert_close(res["plots"][2]["values"], line - signal)


def test_stoch_highest_lowest() -> None:
    hh, ll = DF.h.rolling(14).max(), DF.l.rolling(14).min()
    assert_close(series("ta.highest(high, 14)"), hh)
    assert_close(series("ta.lowest(14)"), ll)
    assert_close(series("ta.stoch(close, high, low, 14)"), 100 * (DF.c - ll) / (hh - ll))


def test_cci() -> None:
    tp = DF.c
    mean = tp.rolling(20).mean()
    md = tp.rolling(20).apply(lambda x: np.abs(x - x.mean()).mean(), raw=True)
    assert_close(series("ta.cci(close, 20)"), (tp - mean) / (0.015 * md))


def test_crossover_matches_definition() -> None:
    fast, slow = DF.c.rolling(5).mean(), DF.c.rolling(20).mean()
    expected = (fast > slow) & (fast.shift() <= slow.shift())
    got = series("ta.crossover(ta.sma(close, 5), ta.sma(close, 20))")
    assert [bool(v) for v in got] == expected.fillna(False).tolist()


def test_change_and_history() -> None:
    assert_close(series("ta.change(close, 3)"), DF.c - DF.c.shift(3))
    assert_close(series("close[2]"), DF.c.shift(2))


def test_pivothigh_lags_by_rightbars() -> None:
    values = series("ta.pivothigh(high, 3, 3)")
    for i, v in enumerate(values):
        if v is not None:
            center = i - 3
            window = DF.h.iloc[center - 3 : center + 4]
            assert v == DF.h.iloc[center] == window.max()


def test_supertrend_direction_is_binary() -> None:
    res = run_script('indicator("t")\n[st, d] = ta.supertrend(3, 10)\nplot(st)\nplot(d)', to_bardata(BARS))
    dirs = {v for v in res["plots"][1]["values"] if v is not None}
    assert dirs <= {1, -1}
    st = res["plots"][0]["values"]
    assert all(v is not None for v in st[20:])
