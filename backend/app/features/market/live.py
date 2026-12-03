"""Shared live streams. One upstream stream per (symbol, timeframe) and one quote poller per
provider, fanned out to any number of listeners (WebSocket clients, the alert engine)."""

import asyncio
import contextlib
import itertools
import logging
import time
from collections.abc import Awaitable, Callable

from app.features.market.providers.base import Bar, Quote
from app.features.market.service import MarketService, market

logger = logging.getLogger(__name__)

BarListener = Callable[[str, str, Bar], Awaitable[None]]
QuoteListener = Callable[[list[Quote]], Awaitable[None]]
STORE_EVERY = 5.0  # seconds between cache writes of the forming bar


class BarStreams:
    def __init__(self, service: MarketService) -> None:
        self.service = service
        self._subs: dict[tuple[str, str], set[BarListener]] = {}
        self._tasks: dict[tuple[str, str], asyncio.Task[None]] = {}
        self.last: dict[tuple[str, str], Bar] = {}

    def subscribe(self, symbol: str, tf: str, listener: BarListener) -> Callable[[], None]:
        key = (symbol, tf)
        self._subs.setdefault(key, set()).add(listener)
        if key not in self._tasks or self._tasks[key].done():
            self._tasks[key] = asyncio.create_task(self._run(key), name=f"bars:{symbol}:{tf}")

        def unsubscribe() -> None:
            listeners = self._subs.get(key)
            if listeners is None:
                return
            listeners.discard(listener)
            if not listeners:
                self._subs.pop(key, None)
                task = self._tasks.pop(key, None)
                if task:
                    task.cancel()

        return unsubscribe

    async def _run(self, key: tuple[str, str]) -> None:
        symbol, tf = key
        provider, ticker = self.service.provider(symbol)
        last_store = 0.0
        while key in self._subs:
            try:
                async for bar in provider.stream_bars(ticker, tf):
                    prev = self.last.get(key)
                    self.last[key] = bar
                    now = time.monotonic()
                    if prev is not None and bar.time > prev.time:
                        await self.service.store_live_bar(symbol, tf, prev)  # closed bar
                    if now - last_store > STORE_EVERY:
                        last_store = now
                        await self.service.store_live_bar(symbol, tf, bar)
                    for listener in list(self._subs.get(key, ())):
                        try:
                            await listener(symbol, tf, bar)
                        except Exception:
                            logger.debug("bar listener failed", exc_info=True)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("bar stream %s %s crashed: %s; restarting", symbol, tf, exc)
                await asyncio.sleep(5)

    async def aclose(self) -> None:
        for task in self._tasks.values():
            task.cancel()
        for task in self._tasks.values():
            with contextlib.suppress(BaseException):
                await task
        self._tasks.clear()
        self._subs.clear()


class QuoteStreams:
    def __init__(self, service: MarketService) -> None:
        self.service = service
        self._ids = itertools.count(1)
        self._subs: dict[int, tuple[set[str], QuoteListener]] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self.last: dict[str, Quote] = {}

    def subscribe(self, symbols: set[str], listener: QuoteListener) -> int:
        sub_id = next(self._ids)
        self._subs[sub_id] = (set(symbols), listener)
        self._ensure()
        return sub_id

    def update(self, sub_id: int, symbols: set[str]) -> None:
        if sub_id in self._subs:
            self._subs[sub_id] = (set(symbols), self._subs[sub_id][1])
            self._ensure()

    def unsubscribe(self, sub_id: int) -> None:
        self._subs.pop(sub_id, None)

    def _symbols_for(self, prefix: str) -> list[str]:
        out: set[str] = set()
        for symbols, _ in self._subs.values():
            out.update(s for s in symbols if s.split(":", 1)[0].upper() == prefix)
        return sorted(out)

    def _ensure(self) -> None:
        prefixes = {s.split(":", 1)[0].upper() for symbols, _ in self._subs.values() for s in symbols}
        for prefix in prefixes:
            task = self._tasks.get(prefix)
            if task is None or task.done():
                self._tasks[prefix] = asyncio.create_task(self._run(prefix), name=f"quotes:{prefix}")

    async def _run(self, prefix: str) -> None:
        try:
            provider = self.service.providers.by_prefix(prefix)
        except ValueError:
            return
        while symbols := self._symbols_for(prefix):
            try:
                quotes = await self.service.quotes(symbols)
                self.last.update(quotes)
                for wanted, listener in list(self._subs.values()):
                    batch = [q for s, q in quotes.items() if s in wanted]
                    if batch:
                        try:
                            await listener(batch)
                        except Exception:
                            logger.debug("quote listener failed", exc_info=True)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("quote poll %s failed: %s", prefix, exc)
            await asyncio.sleep(provider.quote_interval)

    async def aclose(self) -> None:
        for task in self._tasks.values():
            task.cancel()
        self._tasks.clear()
        self._subs.clear()


bar_streams = BarStreams(market)
quote_streams = QuoteStreams(market)
