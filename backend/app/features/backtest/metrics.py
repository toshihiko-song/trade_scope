"""Performance statistics for a backtest (pure functions over the broker's report)."""

import math
from datetime import UTC, datetime
from itertools import pairwise
from typing import Any

RISK_FREE_ANNUAL = 0.02  # as TradingView's default risk_free_rate
MAX_CURVE_POINTS = 2000


def _safe_div(a: float, b: float) -> float | None:
    return a / b if b else None


def trade_stats(trades: list[dict[str, Any]], initial: float) -> dict[str, Any]:
    """Statistics over closed trades (one direction or all)."""
    pnls = [t["pnl"] for t in trades]
    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] < 0]
    gross_profit = sum(t["pnl"] for t in wins)
    gross_loss = -sum(t["pnl"] for t in losses)
    net = sum(pnls)

    def bars(ts: list[dict[str, Any]]) -> float | None:
        return _safe_div(sum(t["exitBar"] - t["entryBar"] for t in ts), len(ts))

    streak = best_win = best_loss = 0
    for p in pnls:
        streak = (max(streak, 0) + 1) if p > 0 else (min(streak, 0) - 1) if p < 0 else 0
        best_win, best_loss = max(best_win, streak), max(best_loss, -streak)
    avg_win = _safe_div(gross_profit, len(wins))
    avg_loss = _safe_div(gross_loss, len(losses))
    return {
        "netProfit": net,
        "netProfitPercent": net / initial * 100 if initial else 0.0,
        "grossProfit": gross_profit,
        "grossLoss": gross_loss,
        "profitFactor": _safe_div(gross_profit, gross_loss),
        "totalTrades": len(trades),
        "winningTrades": len(wins),
        "losingTrades": len(losses),
        "percentProfitable": len(wins) / len(trades) * 100 if trades else None,
        "avgTrade": _safe_div(net, len(trades)),
        "avgTradePercent": _safe_div(sum(t["pnlPercent"] for t in trades), len(trades)),
        "avgWin": avg_win,
        "avgLoss": avg_loss,
        "ratioAvgWinLoss": _safe_div(avg_win or 0, avg_loss or 0) if avg_win and avg_loss else None,
        "largestWin": max((t["pnl"] for t in wins), default=None),
        "largestLoss": -max((-t["pnl"] for t in losses), default=0) if losses else None,
        "largestWinPercent": max((t["pnlPercent"] for t in wins), default=None),
        "largestLossPercent": min((t["pnlPercent"] for t in losses), default=None),
        "avgBarsInTrade": bars(trades),
        "avgBarsInWinning": bars(wins),
        "avgBarsInLosing": bars(losses),
        "maxConsecutiveWins": best_win,
        "maxConsecutiveLosses": best_loss,
        "commission": sum(t["commission"] for t in trades),
    }


def _monthly_returns(times: list[int], equity: list[float | None]) -> list[float]:
    last_by_month: dict[tuple[int, int], float] = {}
    first: float | None = None
    for t, e in zip(times, equity, strict=True):
        if e is None:
            continue
        if first is None:
            first = e
        d = datetime.fromtimestamp(t / 1000, UTC)
        last_by_month[(d.year, d.month)] = e
    values = ([first] if first is not None else []) + list(last_by_month.values())
    return [b / a - 1 for a, b in pairwise(values) if a]


def ratios(times: list[int], equity: list[float | None]) -> tuple[float | None, float | None]:
    """Sharpe and Sortino on monthly returns, as TradingView reports them."""
    returns = _monthly_returns(times, equity)
    if len(returns) < 2:
        return None, None
    rf = RISK_FREE_ANNUAL / 12
    mean = sum(returns) / len(returns)
    sd = math.sqrt(sum((r - mean) ** 2 for r in returns) / len(returns))
    downside = math.sqrt(sum(min(0.0, r - rf) ** 2 for r in returns) / len(returns))
    return _safe_div(mean - rf, sd), _safe_div(mean - rf, downside)


def summarize(report: dict[str, Any], times: list[int], closes: list[float]) -> dict[str, Any]:
    settings = report["settings"]
    initial = settings["initialCapital"]
    equity: list[float | None] = report["equity"]
    trades = report["trades"]
    done = [t for t in trades if not t["open"]]
    still_open = [t for t in trades if t["open"]]

    first = next((i for i, e in enumerate(equity) if e is not None), None)
    peak = initial
    max_dd = max_dd_pct = 0.0
    trough = initial
    max_runup = 0.0
    for e in equity:
        if e is None:
            continue
        peak = max(peak, e)
        if peak - e > max_dd:
            max_dd = peak - e
            max_dd_pct = (peak - e) / peak * 100 if peak else 0.0
        trough = min(trough, e)
        max_runup = max(max_runup, e - trough)
    buy_hold = None
    if first is not None and closes[first]:
        buy_hold = initial * (closes[-1] / closes[first] - 1)
    sharpe, sortino = ratios(times, equity)
    final = next((e for e in reversed(equity) if e is not None), initial)

    return {
        "all": trade_stats(done, initial),
        "long": trade_stats([t for t in done if t["direction"] == "long"], initial),
        "short": trade_stats([t for t in done if t["direction"] == "short"], initial),
        "openTrades": len(still_open),
        "openPnl": sum(t["pnl"] for t in still_open),
        "finalEquity": final,
        "maxDrawdown": max_dd,
        "maxDrawdownPercent": max_dd_pct,
        "maxRunup": max_runup,
        "buyHoldReturn": buy_hold,
        "buyHoldReturnPercent": buy_hold / initial * 100 if buy_hold is not None and initial else None,
        "sharpe": sharpe,
        "sortino": sortino,
        "startTime": times[first] if first is not None else None,
        "endTime": times[-1] if times else None,
        "bars": len(times) - (first or 0),
    }


def equity_curve(report: dict[str, Any], times: list[int], closes: list[float]) -> list[dict[str, Any]]:
    """Equity, drawdown % and buy-and-hold equity, thinned to at most MAX_CURVE_POINTS points."""
    initial = report["settings"]["initialCapital"]
    equity = report["equity"]
    first = next((i for i, e in enumerate(equity) if e is not None), None)
    if first is None:
        return []
    idx = list(range(first, len(equity)))
    step = max(1, math.ceil(len(idx) / MAX_CURVE_POINTS))
    keep = idx[::step]
    if keep[-1] != idx[-1]:
        keep.append(idx[-1])
    out: list[dict[str, Any]] = []
    peak = initial
    base = closes[first]
    j = first
    for i in keep:
        # Track the peak over every bar, not only the kept ones, so drawdowns are exact.
        while j <= i:
            if equity[j] is not None:
                peak = max(peak, equity[j])
            j += 1
        e = equity[i]
        out.append({
            "time": times[i],
            "equity": e,
            "drawdown": (e - peak) / peak * 100 if e is not None and peak else 0.0,
            "buyHold": initial * closes[i] / base if base else None,
        })
    return out
