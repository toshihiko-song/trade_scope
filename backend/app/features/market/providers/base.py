"""Market data provider protocol and shared helpers."""

import asyncio
import logging
import math
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import asdict, dataclass

import pandas as pd

logger = logging.getLogger(__name__)

TIMEFRAMES: dict[str, int] = {
    "1m": 60_000,
    "3m": 180_000,
    "5m": 300_000,
    "15m": 900_000,
    "30m": 1_800_000,
    "1h": 3_600_000,
    "2h": 7_200_000,
    "4h": 14_400_000,
    "1d": 86_400_000,
    "1w": 604_800_000,
}


def timeframe_ms(tf: str) -> int:
    try:
        return TIMEFRAMES[tf]
    except KeyError:
        raise ValueError(f"unsupported timeframe {tf!r}") from None


@dataclass(frozen=True, slots=True)
class Bar:
    time: int  # open time, epoch ms UTC
    open: float
    high: float
    low: float
    close: float
    volume: float

    def to_dict(self) -> dict[str, float | int]:
        return asdict(self)


@dataclass(frozen=True, slots=True)
class SymbolInfo:
    symbol: str  # full id, e.g. "MEXC:BTC/USDT", "US:AAPL", "PSE:JFC"
    name: str
    market: str  # crypto | stock
    kind: str  # spot | perp | equity | etf | index
    exchange: str
    currency: str | None = None

    def to_dict(self) -> dict[str, str | None]:
        return asdict(self)


@dataclass(frozen=True, slots=True)
class Quote:
    symbol: str
    last: float
    change: float | None = None
    change_pct: float | None = None
    volume: float | None = None
    time: int | None = None

    def to_dict(self) -> dict[str, float | int | str | None]:
        return {"symbol": self.symbol, "last": self.last, "change": self.change, "changePct": self.change_pct,
                "volume": self.volume, "time": self.time}


class Provider(ABC):
    """A source of bars and quotes for one symbol prefix. `ticker` excludes the prefix."""

    prefix: str
    quote_interval: float = 15.0
    poll_interval: float = 5.0  # bar polling cadence when no push stream exists

    @property
    @abstractmethod
    def timeframes(self) -> list[str]: ...

    @abstractmethod
    async def search(self, query: str, limit: int = 20) -> list[SymbolInfo]: ...

    @abstractmethod
    async def bars(self, ticker: str, tf: str, *, end: int | None = None, limit: int = 500) -> list[Bar]:
        """Up to `limit` bars with open time < `end` (or the latest bars when `end` is None), ascending."""

    @abstractmethod
    async def quotes(self, tickers: list[str]) -> dict[str, Quote]:
        """Keyed by ticker (without prefix)."""

    def full(self, ticker: str) -> str:
        return f"{self.prefix}:{ticker}"

    async def stream_bars(self, ticker: str, tf: str) -> AsyncIterator[Bar]:
        """Default: poll the latest bars and yield those that changed."""
        last: Bar | None = None
        while True:
            try:
                for bar in await self.bars(ticker, tf, limit=2):
                    if last is None or bar.time > last.time or (bar.time == last.time and bar != last):
                        last = bar
                        yield bar
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("polling %s %s failed: %s", self.full(ticker), tf, exc)
            await asyncio.sleep(self.poll_interval)


def bars_from_frame(df: pd.DataFrame, decimals: int | None = None) -> list[Bar]:
    """DataFrame with a datetime index (UTC or naive UTC) and OHLCV columns → bars.

    `decimals` rounds prices, e.g. to strip float noise from split/dividend-adjusted stock data.
    """
    if df.empty:
        return []
    df = df.dropna(subset=["open", "high", "low", "close"])
    index = pd.DatetimeIndex(df.index)
    index = index.tz_localize("UTC") if index.tz is None else index.tz_convert("UTC")
    times = (index.asi8 // 10**6) if index.unit == "ns" else index.as_unit("ms").asi8
    if decimals is not None:
        df = df.round({"open": decimals, "high": decimals, "low": decimals, "close": decimals})
    return [
        Bar(int(t), float(o), float(h), float(lo), float(c), 0.0 if math.isnan(v) else float(v))
        for t, o, h, lo, c, v in zip(
            times, df["open"], df["high"], df["low"], df["close"], df["volume"], strict=True
        )
    ]


def resample(bars: list[Bar], tf: str) -> list[Bar]:
    """Aggregate lower-timeframe bars into `tf` buckets aligned to UTC epoch."""
    if not bars:
        return []
    step = timeframe_ms(tf)
    out: list[Bar] = []
    for bar in bars:
        bucket = bar.time - bar.time % step if tf != "1w" else _week_start(bar.time)
        if out and out[-1].time == bucket:
            prev = out[-1]
            out[-1] = Bar(
                bucket, prev.open, max(prev.high, bar.high), min(prev.low, bar.low), bar.close, prev.volume + bar.volume
            )
        else:
            out.append(Bar(bucket, bar.open, bar.high, bar.low, bar.close, bar.volume))
    return out


def _week_start(ts: int) -> int:
    # Epoch day 0 was a Thursday; weeks start on Monday.
    day = ts // 86_400_000
    return (day - (day + 3) % 7) * 86_400_000
