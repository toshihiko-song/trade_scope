"""Run a strategy() script over history and report trades, equity and statistics."""

import time
from typing import Any

from app.features.backtest.metrics import equity_curve, summarize
from app.features.market.providers.base import timeframe_ms
from app.features.scripts import service as scripts

# Longest backtest, in bars of the chart timeframe (about 2.8 years of 1h bars).
MAX_BACKTEST_BARS = 25_000


class NotAStrategy(ValueError):
    pass


async def run(source: str, symbol: str, tf: str, inputs: dict[str, Any], start: int | None,
              overrides: dict[str, Any]) -> dict[str, Any]:
    if start is None:
        start = int(time.time() * 1000) - MAX_BACKTEST_BARS * timeframe_ms(tf)
    result = await scripts.execute(
        source, symbol, tf, inputs, limit=scripts.MAX_LIMIT, start=start, max_bars=MAX_BACKTEST_BARS,
        strategy_overrides=overrides, strategy_from=start,
    )
    report = result.get("strategy")
    if report is None:
        raise NotAStrategy(
            "This script is an indicator. Backtesting needs a strategy: declare it with strategy() and place "
            "orders with strategy.entry / strategy.exit / strategy.close."
        )
    times: list[int] = result["times"]
    closes: list[float] = result["closes"]
    return {
        "meta": result["meta"],
        "settings": report["settings"],
        "inputs": result["inputs"],
        "summary": summarize(report, times, closes),
        "equity": equity_curve(report, times, closes),
        "trades": report["trades"],
        "warnings": result["warnings"],
        "symbol": symbol,
        "timeframe": tf,
        "historyStart": times[0] if times else None,
    }
