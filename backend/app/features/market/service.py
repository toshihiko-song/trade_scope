"""Bars with a SQLite cache in front of the providers.

- Latest window: if the cache already holds `limit` bars, only bars since the newest cached
  bar are fetched; if that leaves a gap (the app was off for long), the series is re-fetched.
- History paging (`end` given): served from cache when complete, otherwise fetched and stored.
"""

import asyncio
import logging
from itertools import pairwise

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.sqlite import insert

from app.core.db import session_scope
from app.features.market.models import CachedBar
from app.features.market.providers.base import Bar, Provider, Quote, SymbolInfo, timeframe_ms
from app.features.market.providers.registry import ProviderRegistry, registry

logger = logging.getLogger(__name__)

MAX_LIMIT = 2000


def _store(symbol: str, tf: str, bars: list[Bar]) -> None:
    if not bars:
        return
    rows = [
        {"symbol": symbol, "timeframe": tf, "time": b.time, "open": b.open, "high": b.high, "low": b.low,
         "close": b.close, "volume": b.volume}
        for b in bars
    ]
    with session_scope() as s:
        for i in range(0, len(rows), 500):
            stmt = insert(CachedBar).values(rows[i : i + 500])
            stmt = stmt.on_conflict_do_update(
                index_elements=["symbol", "timeframe", "time"],
                set_={k: stmt.excluded[k] for k in ("open", "high", "low", "close", "volume")},
            )
            s.execute(stmt)


def _load(symbol: str, tf: str, end: int | None, limit: int) -> list[Bar]:
    with session_scope() as s:
        q = select(CachedBar).where(CachedBar.symbol == symbol, CachedBar.timeframe == tf)
        if end is not None:
            q = q.where(CachedBar.time < end)
        rows = s.scalars(q.order_by(CachedBar.time.desc()).limit(limit)).all()
        return [Bar(r.time, r.open, r.high, r.low, r.close, r.volume) for r in reversed(rows)]


def _stats(symbol: str, tf: str) -> tuple[int, int | None]:
    with session_scope() as s:
        count, newest = s.execute(
            select(func.count(), func.max(CachedBar.time)).where(
                CachedBar.symbol == symbol, CachedBar.timeframe == tf
            )
        ).one()
        return int(count), newest


def _purge(symbol: str, tf: str) -> None:
    with session_scope() as s:
        s.execute(delete(CachedBar).where(CachedBar.symbol == symbol, CachedBar.timeframe == tf))


def _contiguous(bars: list[Bar], tf: str) -> bool:
    """Crypto trades 24/7, so gaps mean missing data. Stock sessions have natural gaps."""
    step = timeframe_ms(tf)
    return all(b.time - a.time <= step for a, b in pairwise(bars))


class MarketService:
    def __init__(self, providers: ProviderRegistry) -> None:
        self.providers = providers

    def provider(self, symbol: str) -> tuple[Provider, str]:
        return self.providers.resolve(symbol)

    async def bars(self, symbol: str, tf: str, end: int | None = None, limit: int = 500) -> list[Bar]:
        limit = max(1, min(limit, MAX_LIMIT))
        provider, ticker = self.provider(symbol)
        if tf not in provider.timeframes:
            raise ValueError(f"{provider.prefix} does not support timeframe {tf}")
        if end is None:
            return await self._latest(symbol, tf, provider, ticker, limit)
        cached = await asyncio.to_thread(_load, symbol, tf, end, limit)
        if len(cached) >= limit and (provider.prefix in ("US", "PSE") or _contiguous(cached, tf)):
            return cached
        fetched = await provider.bars(ticker, tf, end=end, limit=limit)
        await asyncio.to_thread(_store, symbol, tf, fetched)
        return fetched if len(fetched) >= len(cached) else cached

    async def _latest(self, symbol: str, tf: str, provider: Provider, ticker: str, limit: int) -> list[Bar]:
        count, newest = await asyncio.to_thread(_stats, symbol, tf)
        if count >= limit and newest is not None:
            since_newest = await provider.bars(ticker, tf, limit=200)
            if since_newest and since_newest[0].time <= newest:
                await asyncio.to_thread(_store, symbol, tf, since_newest)
                cached = await asyncio.to_thread(_load, symbol, tf, None, limit)
                if provider.prefix in ("US", "PSE") or _contiguous(cached, tf):
                    return cached
            await asyncio.to_thread(_purge, symbol, tf)  # gap: start over
        fresh = await provider.bars(ticker, tf, limit=limit)
        await asyncio.to_thread(_store, symbol, tf, fresh)
        return fresh

    async def store_live_bar(self, symbol: str, tf: str, bar: Bar) -> None:
        await asyncio.to_thread(_store, symbol, tf, [bar])

    async def search(self, query: str, exchanges: list[str], limit: int = 30) -> list[SymbolInfo]:
        """Search crypto exchanges, US and PSE concurrently. `binance:eth` restricts to one prefix."""
        prefix, sep, rest = query.partition(":")
        if sep:
            try:
                return await self.providers.by_prefix(prefix).search(rest, limit)
            except ValueError:
                return []
        providers = [self.providers.by_prefix(e) for e in exchanges] + [
            self.providers.by_prefix("US"),
            self.providers.by_prefix("PSE"),
        ]

        async def safe(p: Provider) -> list[SymbolInfo]:
            try:
                return await asyncio.wait_for(p.search(query, 12), timeout=8)
            except Exception as exc:
                logger.warning("search on %s failed: %s", p.prefix, exc)
                return []

        results = await asyncio.gather(*(safe(p) for p in providers))
        # Interleave so every market gets representation near the top.
        merged: list[SymbolInfo] = []
        for i in range(max((len(r) for r in results), default=0)):
            merged.extend(r[i] for r in results if i < len(r))
        return merged[:limit]

    async def quotes(self, symbols: list[str]) -> dict[str, Quote]:
        groups: dict[str, tuple[Provider, list[str]]] = {}
        for sym in symbols:
            try:
                provider, ticker = self.provider(sym)
            except ValueError:
                continue
            groups.setdefault(provider.prefix, (provider, []))[1].append(ticker)
        results = await asyncio.gather(
            *(p.quotes(tickers) for p, tickers in groups.values()), return_exceptions=True
        )
        out: dict[str, Quote] = {}
        for res in results:
            if isinstance(res, BaseException):
                logger.warning("quotes failed: %s", res)
                continue
            for q in res.values():
                out[q.symbol] = q
        return out


market = MarketService(registry)
