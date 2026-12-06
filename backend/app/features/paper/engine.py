"""Paper trading engine: watches live prices for every symbol with an open position or a pending
order, and fills orders and fires stops, targets and liquidations when the price reaches them."""

import asyncio
import logging
import time
from collections.abc import Callable
from typing import Any

from app.core.db import session_scope
from app.core.events import bus
from app.features.market.live import BarStreams, bar_streams
from app.features.market.providers.base import Bar
from app.features.market.service import MarketService, market
from app.features.paper import service
from app.features.paper.service import Fill

logger = logging.getLogger(__name__)

MARK_TTL = 15.0  # seconds a streamed price stays good enough to trade at


class PaperEngine:
    def __init__(self, streams: BarStreams, market_service: MarketService) -> None:
        self.streams = streams
        self.market = market_service
        self.lock = asyncio.Lock()  # every paper mutation (API or engine) runs under it
        self.levels: dict[str, tuple[float, float]] = {}
        self.cross = service.CrossSnapshot(0.0, 0.0, [])
        self.marks: dict[str, tuple[float, float]] = {}  # symbol -> (price, monotonic time)
        self._unsubs: dict[str, Callable[[], None]] = {}
        self.started = False

    async def start(self) -> None:
        self.started = True
        await self.sync()

    async def stop(self) -> None:
        self.started = False
        for unsub in self._unsubs.values():
            unsub()
        self._unsubs.clear()

    def _timeframe(self, symbol: str) -> str | None:
        try:
            provider, _ = self.market.provider(symbol)
        except ValueError:
            return None
        return "1m" if "1m" in provider.timeframes else (provider.timeframes[0] if provider.timeframes else None)

    async def sync(self) -> None:
        """Reload trigger levels and keep one price stream per symbol that needs watching."""

        def load() -> tuple[dict[str, tuple[float, float]], service.CrossSnapshot]:
            with session_scope() as s:
                return service.trigger_levels(s), service.cross_snapshot(s)

        self.levels, self.cross = await asyncio.to_thread(load)
        if not self.started:
            return
        for symbol in set(self._unsubs) - set(self.levels):
            self._unsubs.pop(symbol)()
        for symbol in set(self.levels) - set(self._unsubs):
            tf = self._timeframe(symbol)
            if tf is not None:
                self._unsubs[symbol] = self.streams.subscribe(symbol, tf, self.on_bar)

    # ---- prices ---------------------------------------------------------------------------

    def fresh_marks(self) -> dict[str, float]:
        now = time.monotonic()
        return {sym: price for sym, (price, at) in self.marks.items() if now - at < MARK_TTL}

    def cached_mark(self, symbol: str) -> float | None:
        mark = self.marks.get(symbol)
        return mark[0] if mark and time.monotonic() - mark[1] < MARK_TTL else None

    async def mark_price(self, symbol: str) -> float | None:
        """The price to trade at now: a fresh streamed price, else a quote snapshot."""
        if (mark := self.cached_mark(symbol)) is not None:
            return mark
        try:
            quote = (await self.market.quotes([symbol])).get(symbol)
        except Exception as exc:
            logger.warning("quote for %s failed: %s", symbol, exc)
            quote = None
        if quote is not None and quote.last > 0:
            self.marks[symbol] = (quote.last, time.monotonic())
            return quote.last
        return None

    async def on_bar(self, symbol: str, _tf: str, bar: Bar) -> None:
        price = bar.close
        self.marks[symbol] = (price, time.monotonic())
        up, down = self.levels.get(symbol, (float("inf"), float("-inf")))
        cross_hit = any(sym == symbol for sym, *_ in self.cross.positions) and self.cross.breached(self.fresh_marks())
        if down < price < up and not cross_hit:
            return
        async with self.lock:
            await self.process(symbol, price)

    async def process(self, symbol: str, price: float) -> list[Fill]:
        """Apply `price` to `symbol` (caller holds the lock)."""

        def run() -> list[Fill]:
            with session_scope() as s:
                return service.process_price(s, symbol, price, self.fresh_marks())

        try:
            fills = await asyncio.to_thread(run)
        except Exception:
            logger.exception("paper: processing %s at %s failed", symbol, price)
            return []
        if fills:
            await self.sync()
            for f in fills:
                await bus.publish({"type": "paper_fill", "kind": f.kind, "symbol": f.symbol, "message": f.message,
                                   "pnl": f.pnl})
            await bus.publish({"type": "paper_changed"})
        return fills

    async def after_change(self) -> None:
        await self.sync()
        await bus.publish({"type": "paper_changed"})

    def unrealized(self, position: Any) -> tuple[float | None, float | None]:
        mark = self.cached_mark(position.symbol)
        return (None, None) if mark is None else (mark, service.unrealized(position, mark))


engine = PaperEngine(bar_streams, market)
