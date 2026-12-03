"""Crypto bars/quotes through CCXT (any exchange). Tickers are CCXT symbols: `BTC/USDT`, `BTC/USDT:USDT`."""

import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Any

from ccxt.base import errors as ccxt_errors

from app.features.exchange.ccxt_client import ExchangePool, translate
from app.features.market.providers.base import (
    TIMEFRAMES,
    Bar,
    Provider,
    Quote,
    SymbolInfo,
    resample,
    timeframe_ms,
)

logger = logging.getLogger(__name__)

PAGE = 1000
STABLE_QUOTES = ("USDT", "USDC", "USD", "FDUSD")


class CcxtProvider(Provider):
    poll_interval = 2.0

    def __init__(self, exchange_id: str, pool: ExchangePool, quote_interval: float = 3.0) -> None:
        self.exchange_id = exchange_id.lower()
        self.prefix = exchange_id.upper()
        self.pool = pool
        self.quote_interval = quote_interval

    @property
    def exchange(self) -> Any:
        return self.pool.get(self.exchange_id)

    @property
    def timeframes(self) -> list[str]:
        return list(TIMEFRAMES)

    def _native(self, tf: str) -> bool:
        return tf in (self.exchange.timeframes or {})

    def _base_tf(self, tf: str) -> str:
        """Largest natively supported timeframe that evenly divides `tf`."""
        target = timeframe_ms(tf)
        candidates = [t for t in TIMEFRAMES if self._native(t) and target % timeframe_ms(t) == 0]
        if not candidates:
            raise ValueError(f"{self.prefix} cannot build {tf} bars")
        return max(candidates, key=timeframe_ms)

    # ---- metadata -------------------------------------------------------------------------

    async def search(self, query: str, limit: int = 20) -> list[SymbolInfo]:
        markets = await self.pool.markets(self.exchange_id)
        q = query.upper().replace("/", "").replace(":", "").replace("-", "").strip()
        scored: list[tuple[int, SymbolInfo]] = []
        for m in markets.values():
            if m.get("active") is False or not (m.get("spot") or (m.get("swap") and m.get("linear"))):
                continue
            base, quote = (m.get("base") or ""), (m.get("quote") or "")
            compact = f"{base}{quote}"
            if q and not (compact.startswith(q) or base.startswith(q)):
                continue
            score = 0 if base == q or compact == q else 1 if compact.startswith(q) else 2
            score = score * 10 + (0 if quote == "USDT" else 2 if quote in STABLE_QUOTES else 5) + (0 if m.get("spot") else 1)
            kind = "spot" if m.get("spot") else "perp"
            name = f"{base} / {quote}" + (" Perpetual" if kind == "perp" else "")
            scored.append((score, SymbolInfo(self.full(m["symbol"]), name, "crypto", kind, self.prefix, quote)))
        scored.sort(key=lambda s: (s[0], s[1].symbol))
        return [s for _, s in scored[:limit]]

    # ---- bars -----------------------------------------------------------------------------

    async def _fetch(self, ticker: str, tf: str, since: int | None, limit: int) -> list[Bar]:
        try:
            rows = await self.exchange.fetch_ohlcv(ticker, tf, since, limit)
        except ccxt_errors.BaseError as exc:
            raise translate(exc) from exc
        return [Bar(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5] or 0)) for r in rows]

    async def _range(self, ticker: str, tf: str, end: int | None, count: int) -> list[Bar]:
        """`count` native bars ending before `end` (or now), paging backwards."""
        step = timeframe_ms(tf)
        if end is None:
            if count <= PAGE:
                return await self._fetch(ticker, tf, None, count)
            end = self.exchange.milliseconds() + step
        out: dict[int, Bar] = {}
        cursor = end
        page_size = PAGE
        now = self.exchange.milliseconds()
        retried_at: int | None = None
        while len(out) < count:
            n = min(page_size, count - len(out))
            since = cursor - n * step
            raw = await self._fetch(ticker, tf, since, n)
            page = [b for b in raw if b.time < cursor]
            if not page:
                break
            # A bar newer than the page's last one should exist (it has opened and is before the cursor).
            newest_missing = page[-1].time + step < cursor and page[-1].time + step <= now
            if len(raw) < n and newest_missing and retried_at != cursor:
                # The exchange capped the page (MEXC: 500) and returned the *oldest* rows from `since`,
                # so the newest part of this window is missing. Learn the cap and refetch the window
                # once; if bars are still missing after that, they are genuinely absent.
                page_size = len(raw)
                retried_at = cursor
                continue
            for b in page:
                out[b.time] = b
            cursor = page[0].time
        bars = sorted(out.values(), key=lambda b: b.time)
        return bars[-count:]

    async def bars(self, ticker: str, tf: str, *, end: int | None = None, limit: int = 500) -> list[Bar]:
        await self.pool.markets(self.exchange_id)
        if self._native(tf):
            bars = await self._range(ticker, tf, end, limit)
        else:
            base = self._base_tf(tf)
            factor = timeframe_ms(tf) // timeframe_ms(base)
            bars = resample(await self._range(ticker, base, end, limit * factor + factor), tf)
        if end is not None:
            bars = [b for b in bars if b.time < end]
        return bars[-limit:]

    async def stream_bars(self, ticker: str, tf: str) -> AsyncIterator[Bar]:
        exchange = self.exchange
        if not (self._native(tf) and exchange.has.get("watchOHLCV")):
            async for bar in super().stream_bars(ticker, tf):
                yield bar
            return
        failures = 0
        while failures < 3:
            try:
                candles = await exchange.watch_ohlcv(ticker, tf)
                failures = 0
                for r in candles[-2:]:
                    yield Bar(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5] or 0))
            except asyncio.CancelledError:
                raise
            except ccxt_errors.NotSupported:
                break
            except Exception as exc:
                failures += 1
                logger.warning("watch_ohlcv %s %s failed (%d): %s", self.full(ticker), tf, failures, exc)
                await asyncio.sleep(2 * failures)
        logger.info("falling back to polling for %s %s", self.full(ticker), tf)
        async for bar in super().stream_bars(ticker, tf):
            yield bar

    # ---- quotes ---------------------------------------------------------------------------

    async def quotes(self, tickers: list[str]) -> dict[str, Quote]:
        if not tickers:
            return {}
        markets = await self.pool.markets(self.exchange_id)
        groups: dict[str, list[str]] = {}
        for t in tickers:
            m = markets.get(t)
            if m is None:
                continue
            groups.setdefault(m.get("type") or "spot", []).append(t)
        out: dict[str, Quote] = {}
        for symbols in groups.values():
            try:
                raw = await self.exchange.fetch_tickers(symbols)
            except ccxt_errors.BaseError as exc:
                logger.warning("fetch_tickers %s failed: %s", self.prefix, exc)
                continue
            for sym, t in raw.items():
                last = t.get("last") or t.get("close")
                if last is None:
                    continue
                change, pct = t.get("change"), t.get("percentage")
                open_ = t.get("open")
                if pct is None and open_:
                    change = last - open_
                    pct = change / open_ * 100
                out[sym] = Quote(
                    self.full(sym),
                    float(last),
                    None if change is None else float(change),
                    None if pct is None else float(pct),
                    t.get("quoteVolume") or t.get("baseVolume"),
                    t.get("timestamp"),
                )
        return out
