"""US stocks, ETFs and indices from Yahoo Finance via `yfinance` (keyless, unofficial).

Limits imposed by Yahoo: 1m data covers only the last ~30 days, at most 7 days per request;
other intraday intervals cover ~60 days, hourly ~730 days. "Live" is polled.
"""

import asyncio
import logging
import time
from datetime import UTC, datetime, timedelta

import pandas as pd
import yfinance as yf

from app.features.market.providers.base import (
    Bar,
    Provider,
    Quote,
    SymbolInfo,
    bars_from_frame,
    resample,
    timeframe_ms,
)

logger = logging.getLogger(__name__)

# Adjusted prices carry float noise (351.04000854); US quotes need no more than 4 decimals.
PRICE_DECIMALS = 4

# our timeframe -> (yahoo interval, our base timeframe it represents)
NATIVE = {"1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "1d": "1d", "1w": "1wk"}
DERIVED = {"3m": "1m", "2h": "1h", "4h": "1h"}
MAX_LOOKBACK = {"1m": timedelta(days=29), "5m": timedelta(days=59), "15m": timedelta(days=59),
                "30m": timedelta(days=59), "1h": timedelta(days=729)}
MAX_SPAN = {"1m": timedelta(days=7)}
ALLOWED_TYPES = {"EQUITY": "equity", "ETF": "etf", "INDEX": "index", "MUTUALFUND": "etf"}


def _frame(df: pd.DataFrame) -> pd.DataFrame:
    return df.rename(columns=str.lower)[["open", "high", "low", "close", "volume"]]


class YahooProvider(Provider):
    prefix = "US"
    poll_interval = 15.0

    def __init__(self, quote_interval: float = 15.0) -> None:
        self.quote_interval = quote_interval

    @property
    def timeframes(self) -> list[str]:
        return ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w"]

    async def search(self, query: str, limit: int = 20) -> list[SymbolInfo]:
        if not query.strip():
            return []

        def run() -> list[dict]:
            return yf.Search(query, max_results=limit, news_count=0, lists_count=0).quotes or []

        try:
            quotes = await asyncio.to_thread(run)
        except Exception as exc:
            logger.warning("yahoo search failed: %s", exc)
            return []
        out = []
        for q in quotes:
            kind = ALLOWED_TYPES.get(q.get("quoteType", ""))
            sym = q.get("symbol", "")
            # Keep US listings: no exchange suffix (indices like ^GSPC are fine).
            if not kind or ("." in sym and not sym.startswith("^")):
                continue
            name = q.get("shortname") or q.get("longname") or sym
            out.append(SymbolInfo(self.full(sym), name, "stock", kind, q.get("exchDisp") or "US", "USD"))
        return out

    def _history(self, ticker: str, interval: str, start: datetime, end: datetime) -> list[Bar]:
        df = yf.Ticker(ticker).history(start=start, end=end, interval=interval, auto_adjust=True, actions=False)
        return bars_from_frame(_frame(df), decimals=PRICE_DECIMALS) if not df.empty else []

    async def bars(self, ticker: str, tf: str, *, end: int | None = None, limit: int = 500) -> list[Bar]:
        base = DERIVED.get(tf, tf)
        interval = NATIVE[base]
        now = datetime.now(UTC)
        end_dt = datetime.fromtimestamp(end / 1000, UTC) if end else now + timedelta(days=1)
        step = timeframe_ms(tf)
        # Markets trade ~6.5h × 5 days, so intraday spans need ~5.5× the bar count in calendar time.
        factor = 1.6 if step >= 86_400_000 else 5.5
        start_dt = end_dt - timedelta(milliseconds=step * limit * factor) - timedelta(days=4)
        if base in MAX_LOOKBACK:
            start_dt = max(start_dt, now - MAX_LOOKBACK[base])
        if base in MAX_SPAN:
            start_dt = max(start_dt, end_dt - MAX_SPAN[base])
        if start_dt >= end_dt:
            return []
        bars = await asyncio.to_thread(self._history, ticker, interval, start_dt, end_dt)
        if tf in DERIVED:
            bars = resample(bars, tf)
        if end is not None:
            bars = [b for b in bars if b.time < end]
        return bars[-limit:]

    async def quotes(self, tickers: list[str]) -> dict[str, Quote]:
        if not tickers:
            return {}

        def run() -> pd.DataFrame:
            return yf.download(
                tickers, period="5d", interval="1d", group_by="ticker", progress=False,
                auto_adjust=True, threads=True,
            )

        try:
            df = await asyncio.to_thread(run)
        except Exception as exc:
            logger.warning("yahoo quotes failed: %s", exc)
            return {}
        out: dict[str, Quote] = {}
        now = int(time.time() * 1000)
        for t in tickers:
            try:
                sub = df[t] if isinstance(df.columns, pd.MultiIndex) else df
                closes = sub["Close"].dropna()
            except KeyError:
                continue
            if closes.empty:
                continue
            last = round(float(closes.iloc[-1]), PRICE_DECIMALS)
            prev = round(float(closes.iloc[-2]), PRICE_DECIMALS) if len(closes) > 1 else None
            change = last - prev if prev else None
            vol = sub["Volume"].dropna()
            out[t] = Quote(
                self.full(t), last, change, (change / prev * 100) if prev and change is not None else None,
                float(vol.iloc[-1]) if not vol.empty else None, now,
            )
        return out
