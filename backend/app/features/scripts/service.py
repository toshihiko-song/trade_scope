import asyncio
import math
import time
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.features.market.providers.base import Bar, timeframe_ms
from app.features.market.service import MAX_LIMIT, market
from app.features.scripts.models import Script
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.runtime import BarData, MissingSecurityData, run_script
from app.features.scripts.presets import PRESETS


class NotFound(LookupError):
    pass


def list_scripts(db: Session) -> list[Script]:
    if not db.scalar(select(func.count()).select_from(Script)):
        for name, source in PRESETS.items():
            db.add(Script(name=name, source=source, preset=True))
        db.commit()
    return list(db.scalars(select(Script).order_by(Script.preset.desc(), Script.name)).all())


def get(db: Session, script_id: int) -> Script:
    script = db.get(Script, script_id)
    if script is None:
        raise NotFound(f"script {script_id} not found")
    return script


def create(db: Session, name: str, source: str) -> Script:
    script = Script(name=name, source=source, preset=False)
    db.add(script)
    db.commit()
    db.refresh(script)
    return script


def update(db: Session, script_id: int, name: str | None, source: str | None) -> Script:
    script = get(db, script_id)
    if name is not None:
        script.name = name
    if source is not None:
        script.source = source
    db.commit()
    return script


def delete(db: Session, script_id: int) -> None:
    db.delete(get(db, script_id))
    db.commit()


def bar_data(bars: list[Bar]) -> BarData:
    return BarData(
        [b.time for b in bars], [b.open for b in bars], [b.high for b in bars],
        [b.low for b in bars], [b.close for b in bars], [b.volume for b in bars],
    )


def last_bar_confirmed(bars: list[Bar], tf: str) -> bool:
    return bool(bars) and bars[-1].time + timeframe_ms(tf) <= time.time() * 1000


# Distinct symbol/timeframe pairs one script may pull in with request.security().
MAX_SECURITY_REQUESTS = 5
# Extra bars of the requested timeframe before the chart's first bar, for indicator warm-up.
SECURITY_WARMUP_BARS = 300
# Bars run before the chart's oldest loaded bar, so indicators are already warmed up at the left edge.
WARMUP_BARS = 300
# Upper bound on bars in one run (keeps a full-history run within the interpreter's time budget).
MAX_SCRIPT_BARS = 12_000


async def _history(symbol: str, tf: str, limit: int, start: int | None, max_bars: int = MAX_SCRIPT_BARS) -> list[Bar]:
    """The latest `limit` bars, extended back past `start` (plus warm-up) page by page, up to `max_bars`."""
    bars = await market.bars(symbol, tf, limit=min(limit, MAX_LIMIT))
    if start is None:
        return bars
    target = start - WARMUP_BARS * timeframe_ms(tf)
    while bars and bars[0].time > target and len(bars) < max_bars:
        page = await market.bars(symbol, tf, end=bars[0].time, limit=min(MAX_LIMIT, max_bars - len(bars)))
        older = [b for b in page if b.time < bars[0].time]
        if not older:  # reached the start of available history
            break
        bars = older + bars
    return bars


async def _security_bars(need: MissingSecurityData, first_time: int, max_bars: int) -> BarData:
    span = max(0.0, time.time() * 1000 - first_time)
    limit = min(max_bars, math.ceil(span / timeframe_ms(need.timeframe)) + SECURITY_WARMUP_BARS)
    try:
        bars = await market.bars(need.symbol, need.timeframe, limit=min(limit, MAX_LIMIT))
        if len(bars) < limit and bars:  # long backtests: page further back
            bars = await _history(need.symbol, need.timeframe, MAX_LIMIT,
                                  first_time - SECURITY_WARMUP_BARS * timeframe_ms(need.timeframe), max_bars)
    except Exception as exc:
        raise PineError(f"request.security could not load {need.symbol} on {need.timeframe}: {exc}") from exc
    return bar_data(bars)


async def execute(source: str, symbol: str, tf: str, inputs: dict[str, Any], limit: int,
                  start: int | None = None, *, max_bars: int = MAX_SCRIPT_BARS,
                  strategy_overrides: dict[str, Any] | None = None,
                  strategy_from: int | None = None) -> dict[str, Any]:
    """Run a script over `symbol`/`tf`. `strategy_*` only matter for strategy() scripts (backtests)."""
    bars = await _history(symbol, tf, limit, start, max_bars)
    data = bar_data(bars)
    security: dict[tuple[str, str], BarData] = {}
    # request.security() asks for data as it reaches each call; fetch it and run again.
    for _ in range(MAX_SECURITY_REQUESTS + 1):
        try:
            result = await asyncio.to_thread(
                run_script, source, data, inputs=inputs, symbol=symbol, timeframe=tf,
                last_bar_confirmed=last_bar_confirmed(bars, tf), security=security,
                strategy_overrides=strategy_overrides, strategy_from=strategy_from,
            )
            break
        except MissingSecurityData as need:
            if len(security) >= MAX_SECURITY_REQUESTS:
                raise PineError(f"a script can request at most {MAX_SECURITY_REQUESTS} other symbols/timeframes") from None
            security[(need.symbol, need.timeframe)] = await _security_bars(
                need, bars[0].time if bars else 0, max_bars)
    result["times"] = [b.time for b in bars]
    if result.get("strategy") is not None:
        result["closes"] = [b.close for b in bars]  # for buy-and-hold comparison in the tester
    return result
