"""`ta.*` technical analysis built-ins, computed incrementally per call site."""

import math
from typing import Any

from app.features.scripts.pinelite.builtins import Ctx, builtin
from app.features.scripts.pinelite.errors import PineError


def _len(length: Any, name: str = "length") -> int:
    if length is None:
        raise PineError(f"{name} cannot be na")
    n = int(length)
    if n < 1:
        raise PineError(f"{name} must be >= 1")
    return n


def _window(buf: list[Any], n: int) -> list[float] | None:
    if len(buf) < n:
        return None
    w = buf[-n:]
    return None if any(v is None for v in w) else w


def _at(buf: list[Any], n: int) -> Any:
    """Value n entries back (0 = current)."""
    return buf[-1 - n] if len(buf) > n else None


# ---- moving averages -----------------------------------------------------------------------


@builtin("ta.sma")
def sma(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    return None if w is None else math.fsum(w) / n


def _smoothed(c: Ctx, source: Any, n: int, alpha: float) -> Any:
    buf = c.series("src", source)
    prev = c.prev("out")
    if prev is None:
        w = _window(buf, n)
        value = None if w is None else math.fsum(w) / n
    elif source is None:
        value = prev
    else:
        value = alpha * source + (1 - alpha) * prev
    c.series("out", value)
    return value


@builtin("ta.ema")
def ema(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    return _smoothed(c, source, n, 2 / (n + 1))


@builtin("ta.rma")
def rma(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    return _smoothed(c, source, n, 1 / n)


@builtin("ta.wma")
def wma(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    return math.fsum(v * (i + 1) for i, v in enumerate(w)) / (n * (n + 1) / 2)


@builtin("ta.vwma")
def vwma(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    vol = c.rt.series["volume"][c.bar]
    pv = _window(c.series("pv", None if source is None else source * vol), n)
    v = _window(c.series("v", vol), n)
    if pv is None or v is None or not math.fsum(v):
        return None
    return math.fsum(pv) / math.fsum(v)


@builtin("ta.hma")
def hma(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    half = wma(c.sub("half"), source, max(1, n // 2))
    full = wma(c.sub("full"), source, n)
    raw = None if half is None or full is None else 2 * half - full
    return wma(c.sub("out"), raw, max(1, int(math.floor(math.sqrt(n)))))


@builtin("ta.swma")
def swma(c: Ctx, source: Any) -> Any:
    w = _window(c.series("src", source), 4)
    return None if w is None else (w[0] + 2 * w[1] + 2 * w[2] + w[3]) / 6


@builtin("ta.alma")
def alma(c: Ctx, series: Any, length: Any, offset: float = 0.85, sigma: float = 6, floor: bool = False) -> Any:
    n = _len(length)
    w = _window(c.series("src", series), n)
    if w is None:
        return None
    m = math.floor(offset * (n - 1)) if floor else offset * (n - 1)
    s = n / sigma
    weights = [math.exp(-((i - m) ** 2) / (2 * s * s)) for i in range(n)]
    return math.fsum(v * wt for v, wt in zip(w, weights, strict=True)) / math.fsum(weights)


# ---- statistics ----------------------------------------------------------------------------


@builtin("ta.stdev")
def stdev(c: Ctx, source: Any, length: Any, biased: bool = True) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None or (not biased and n < 2):
        return None
    mean = math.fsum(w) / n
    return math.sqrt(math.fsum((v - mean) ** 2 for v in w) / (n if biased else n - 1))


@builtin("ta.variance")
def variance(c: Ctx, source: Any, length: Any, biased: bool = True) -> Any:
    sd = stdev(c, source, length, biased)
    return None if sd is None else sd * sd


@builtin("ta.dev")
def dev(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    mean = math.fsum(w) / n
    return math.fsum(abs(v - mean) for v in w) / n


@builtin("ta.highest")
def highest(c: Ctx, source: Any, length: Any = None) -> Any:
    if length is None:
        source, length = c.rt.series["high"][c.bar], source
    w = _window(c.series("src", source), _len(length))
    return None if w is None else max(w)


@builtin("ta.lowest")
def lowest(c: Ctx, source: Any, length: Any = None) -> Any:
    if length is None:
        source, length = c.rt.series["low"][c.bar], source
    w = _window(c.series("src", source), _len(length))
    return None if w is None else min(w)


@builtin("ta.highestbars")
def highestbars(c: Ctx, source: Any, length: Any = None) -> Any:
    if length is None:
        source, length = c.rt.series["high"][c.bar], source
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    return -(n - 1 - max(range(n), key=lambda i: (w[i], i)))


@builtin("ta.lowestbars")
def lowestbars(c: Ctx, source: Any, length: Any = None) -> Any:
    if length is None:
        source, length = c.rt.series["low"][c.bar], source
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    return -(n - 1 - min(range(n), key=lambda i: (w[i], -i)))


@builtin("ta.median")
def median(c: Ctx, source: Any, length: Any) -> Any:
    w = _window(c.series("src", source), _len(length))
    if w is None:
        return None
    s = sorted(w)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else (s[mid - 1] + s[mid]) / 2


@builtin("ta.linreg")
def linreg(c: Ctx, source: Any, length: Any, offset: Any = 0) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    xs = range(n)
    x_mean = (n - 1) / 2
    y_mean = math.fsum(w) / n
    den = math.fsum((x - x_mean) ** 2 for x in xs)
    slope = math.fsum((x - x_mean) * (y - y_mean) for x, y in zip(xs, w, strict=True)) / den if den else 0.0
    intercept = y_mean - slope * x_mean
    return intercept + slope * (n - 1 - int(offset or 0))


@builtin("ta.percentrank")
def percentrank(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    buf = c.series("src", source)
    w = _window(buf, n + 1)
    if w is None:
        return None
    cur = w[-1]
    return 100 * sum(1 for v in w[:-1] if v <= cur) / n


# ---- momentum / oscillators ----------------------------------------------------------------


@builtin("ta.change")
def change(c: Ctx, source: Any, length: Any = 1) -> Any:
    buf = c.series("src", source)
    prev = _at(buf, int(length))
    if isinstance(source, bool):
        return None if prev is None else source != prev
    return None if source is None or prev is None else source - prev


@builtin("ta.mom")
def mom(c: Ctx, source: Any, length: Any) -> Any:
    return change(c, source, length)


@builtin("ta.roc")
def roc(c: Ctx, source: Any, length: Any) -> Any:
    buf = c.series("src", source)
    prev = _at(buf, _len(length))
    return None if source is None or not prev else 100 * (source - prev) / prev


@builtin("ta.rsi")
def rsi(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    buf = c.series("src", source)
    prev = _at(buf, 1)
    if source is None or prev is None:
        up_v = down_v = None
    else:
        up_v, down_v = max(source - prev, 0.0), max(prev - source, 0.0)
    up = rma(c.sub("up"), up_v, n)
    down = rma(c.sub("down"), down_v, n)
    if up is None or down is None:
        return None
    if down == 0:
        return 100.0
    if up == 0:
        return 0.0
    return 100 - 100 / (1 + up / down)


@builtin("ta.macd")
def macd(c: Ctx, source: Any, fastlen: Any, slowlen: Any, siglen: Any) -> tuple[Any, Any, Any]:
    fast = ema(c.sub("fast"), source, fastlen)
    slow = ema(c.sub("slow"), source, slowlen)
    line = None if fast is None or slow is None else fast - slow
    signal = ema(c.sub("signal"), line, siglen)
    hist = None if line is None or signal is None else line - signal
    return line, signal, hist


@builtin("ta.stoch")
def stoch(c: Ctx, source: Any, high: Any, low: Any, length: Any) -> Any:
    n = _len(length)
    hi = _window(c.series("h", high), n)
    lo = _window(c.series("l", low), n)
    if hi is None or lo is None or source is None:
        return None
    h, low_ = max(hi), min(lo)
    return None if h == low_ else 100 * (source - low_) / (h - low_)


@builtin("ta.cci")
def cci(c: Ctx, source: Any, length: Any) -> Any:
    n = _len(length)
    w = _window(c.series("src", source), n)
    if w is None:
        return None
    mean = math.fsum(w) / n
    md = math.fsum(abs(v - mean) for v in w) / n
    return None if md == 0 else (source - mean) / (0.015 * md)


@builtin("ta.mfi")
def mfi(c: Ctx, series: Any, length: Any) -> Any:
    n = _len(length)
    vol = c.rt.series["volume"][c.bar]
    buf = c.series("src", series)
    prev = _at(buf, 1)
    pos = series * vol if prev is not None and series is not None and series > prev else 0.0
    neg = series * vol if prev is not None and series is not None and series < prev else 0.0
    up = _window(c.series("up", pos if prev is not None else None), n)
    dn = _window(c.series("dn", neg if prev is not None else None), n)
    if up is None or dn is None:
        return None
    su, sd = math.fsum(up), math.fsum(dn)
    return 100.0 if sd == 0 else 100 - 100 / (1 + su / sd)


@builtin("ta.wpr")
def wpr(c: Ctx, length: Any) -> Any:
    n = _len(length)
    s = c.rt.series
    hi = _window(c.series("h", s["high"][c.bar]), n)
    lo = _window(c.series("l", s["low"][c.bar]), n)
    if hi is None or lo is None:
        return None
    h, low_ = max(hi), min(lo)
    return None if h == low_ else 100 * (s["close"][c.bar] - h) / (h - low_)


# ---- volatility / trend --------------------------------------------------------------------


@builtin("ta.tr")
def tr(c: Ctx, handle_na: bool = False) -> Any:
    s = c.rt.series
    i = c.bar
    if i == 0:
        return s["high"][0] - s["low"][0] if handle_na else None
    return s["ta.tr"][i]


@builtin("ta.atr")
def atr(c: Ctx, length: Any) -> Any:
    return rma(c.sub("rma"), tr(c, True), _len(length))


@builtin("ta.bb")
def bb(c: Ctx, series: Any, length: Any, mult: Any) -> tuple[Any, Any, Any]:
    basis = sma(c.sub("basis"), series, length)
    sd = stdev(c.sub("dev"), series, length)
    if basis is None or sd is None or mult is None:
        return basis, None, None
    return basis, basis + mult * sd, basis - mult * sd


@builtin("ta.bbw")
def bbw(c: Ctx, series: Any, length: Any, mult: Any) -> Any:
    basis, upper, lower = bb(c, series, length, mult)
    return None if not basis or upper is None or lower is None else (upper - lower) / basis * 100


@builtin("ta.kc")
def kc(c: Ctx, series: Any, length: Any, mult: Any, useTrueRange: bool = True) -> tuple[Any, Any, Any]:
    basis = ema(c.sub("basis"), series, length)
    s = c.rt.series
    rng = tr(c, True) if useTrueRange else s["high"][c.bar] - s["low"][c.bar]
    span = ema(c.sub("range"), rng, length)
    if basis is None or span is None:
        return basis, None, None
    return basis, basis + mult * span, basis - mult * span


@builtin("ta.supertrend")
def supertrend(c: Ctx, factor: Any, atrPeriod: Any) -> tuple[Any, Any]:
    s = c.rt.series
    i = c.bar
    src = s["hl2"][i]
    a = atr(c.sub("atr"), atrPeriod)
    upper = None if a is None else src + factor * a
    lower = None if a is None else src - factor * a
    prev_lower = c.prev("lower") or 0.0
    prev_upper = c.prev("upper") or 0.0
    prev_close = s["close"][i - 1] if i > 0 else None
    if lower is not None:
        lower = lower if (lower > prev_lower or (prev_close is not None and prev_close < prev_lower)) else prev_lower
    if upper is not None:
        upper = upper if (upper < prev_upper or (prev_close is not None and prev_close > prev_upper)) else prev_upper
    prev_atr = c.prev("atr")
    prev_st = c.prev("st")
    close = s["close"][i]
    if prev_atr is None:
        direction = 1
    elif prev_st == prev_upper:
        direction = -1 if upper is not None and close > upper else 1
    else:
        direction = 1 if lower is not None and close < lower else -1
    st = lower if direction == -1 else upper
    c.series("lower", lower)
    c.series("upper", upper)
    c.series("atr", a)
    c.series("st", st)
    return st, direction


@builtin("ta.dmi")
def dmi(c: Ctx, diLength: Any, adxSmoothing: Any) -> tuple[Any, Any, Any]:
    s = c.rt.series
    i = c.bar
    if i == 0:
        plus_dm = minus_dm = None
    else:
        up = s["high"][i] - s["high"][i - 1]
        down = s["low"][i - 1] - s["low"][i]
        plus_dm = up if up > down and up > 0 else 0.0
        minus_dm = down if down > up and down > 0 else 0.0
    trur = rma(c.sub("tr"), tr(c, False), diLength)
    p = rma(c.sub("plus"), plus_dm, diLength)
    m = rma(c.sub("minus"), minus_dm, diLength)
    plus = None if not trur or p is None else 100 * p / trur
    minus = None if not trur or m is None else 100 * m / trur
    total = None if plus is None or minus is None else plus + minus
    dx = None if total is None else (abs(plus - minus) / (total or 1)) * 100  # type: ignore[operator]
    adx = rma(c.sub("adx"), dx, adxSmoothing)
    return plus, minus, adx


@builtin("ta.vwap")
def vwap(c: Ctx, source: Any = None, anchor: Any = None, stdev_mult: Any = None) -> Any:
    s = c.rt.series
    i = c.bar
    if source is None:
        source = s["hlc3"][i]
    day = s["time"][i] // 86_400_000
    reset = anchor if isinstance(anchor, bool) else c.state.get("day") != day
    if reset:
        c.state["pv"] = c.state["v"] = 0.0
        c.state["day"] = day
    vol = s["volume"][i]
    c.state["pv"] += source * vol
    c.state["v"] += vol
    return c.state["pv"] / c.state["v"] if c.state["v"] else source


@builtin("ta.cum")
def cum(c: Ctx, source: Any) -> Any:
    total = c.prev("sum") or 0.0
    value = total + (source or 0.0)
    c.series("sum", value)
    return value


# ---- events --------------------------------------------------------------------------------


def _pair(c: Ctx, a: Any, b: Any) -> tuple[Any, Any, Any, Any]:
    ba = c.series("a", a)
    bb_ = c.series("b", b)
    return a, b, _at(ba, 1), _at(bb_, 1)


@builtin("ta.crossover")
def crossover(c: Ctx, source1: Any, source2: Any) -> bool:
    a, b, pa, pb = _pair(c, source1, source2)
    return None not in (a, b, pa, pb) and a > b and pa <= pb


@builtin("ta.crossunder")
def crossunder(c: Ctx, source1: Any, source2: Any) -> bool:
    a, b, pa, pb = _pair(c, source1, source2)
    return None not in (a, b, pa, pb) and a < b and pa >= pb


@builtin("ta.cross")
def cross(c: Ctx, source1: Any, source2: Any) -> bool:
    a, b, pa, pb = _pair(c, source1, source2)
    return None not in (a, b, pa, pb) and ((a > b and pa <= pb) or (a < b and pa >= pb))


@builtin("ta.rising")
def rising(c: Ctx, source: Any, length: Any) -> bool:
    n = _len(length)
    w = _window(c.series("src", source), n + 1)
    return w is not None and all(w[-1] > v for v in w[:-1])


@builtin("ta.falling")
def falling(c: Ctx, source: Any, length: Any) -> bool:
    n = _len(length)
    w = _window(c.series("src", source), n + 1)
    return w is not None and all(w[-1] < v for v in w[:-1])


@builtin("ta.barssince")
def barssince(c: Ctx, condition: Any) -> Any:
    last = c.state.get("last")
    if condition:
        c.state["last"] = last = c.bar
    return None if last is None else c.bar - last


@builtin("ta.valuewhen")
def valuewhen(c: Ctx, condition: Any, source: Any, occurrence: Any = 0) -> Any:
    hits: list[Any] = c.state.setdefault("hits", [])
    if condition and c.state.get("hit_bar") != c.bar:
        hits.append(source)
        c.state["hit_bar"] = c.bar
    k = int(occurrence or 0)
    return hits[-1 - k] if len(hits) > k else None


def _pivot(c: Ctx, args: tuple[Any, ...], default: str, is_high: bool) -> Any:
    if len(args) == 2:
        source, (left, right) = c.rt.series[default][c.bar], args
    elif len(args) == 3:
        source, left, right = args
    else:
        raise PineError("pivot functions take (source, leftbars, rightbars) or (leftbars, rightbars)")
    left, right = int(left), int(right)
    w = _window(c.series("src", source), left + right + 1)
    if w is None:
        return None
    center = w[left]
    others = w[:left] + w[left + 1 :]
    if is_high:
        return center if all(center > v for v in others) else None
    return center if all(center < v for v in others) else None


@builtin("ta.pivothigh")
def pivothigh(c: Ctx, *args: Any) -> Any:
    return _pivot(c, args, "high", True)


@builtin("ta.pivotlow")
def pivotlow(c: Ctx, *args: Any) -> Any:
    return _pivot(c, args, "low", False)
