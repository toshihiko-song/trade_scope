"""Philippine Stock Exchange (PSE) data scraped from PSE Edge (keyless, best effort).

PSE Edge exposes daily OHLC and traded value (PHP) per security; there is no free intraday
feed, so only 1d/1w are offered. The volume pane shows traded **value** in PHP.
"""

import asyncio
import logging
import re
import time
from datetime import UTC, datetime, timedelta

import httpx

from app.features.exchange.ccxt_client import BROWSER_HEADERS
from app.features.market.providers.base import Bar, Provider, Quote, SymbolInfo, resample

logger = logging.getLogger(__name__)

BASE = "https://edge.pse.com.ph"
CHUNK_DAYS = 365
_OPTION = re.compile(r'<option value="(\d+)"[^>]*>\s*([^<\s]+)\s*</option>')


class PseProvider(Provider):
    prefix = "PSE"
    poll_interval = 60.0

    def __init__(self, quote_interval: float = 60.0, client: httpx.AsyncClient | None = None) -> None:
        self.quote_interval = quote_interval
        self._client = client
        self._ids: dict[str, tuple[str, str]] = {}  # ticker -> (cmpy_id, security_id)
        self._lock = asyncio.Lock()

    @property
    def client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(base_url=BASE, headers=BROWSER_HEADERS, timeout=20)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()

    @property
    def timeframes(self) -> list[str]:
        return ["1d", "1w"]

    async def _search_raw(self, query: str) -> list[dict]:
        r = await self.client.get("/autoComplete/searchCompanyNameSymbol.ax", params={"term": query})
        r.raise_for_status()
        return r.json() or []

    async def search(self, query: str, limit: int = 20) -> list[SymbolInfo]:
        if not query.strip():
            return []
        try:
            rows = await self._search_raw(query.strip())
        except Exception as exc:
            logger.warning("PSE search failed: %s", exc)
            return []
        q = query.strip().upper()
        rows.sort(key=lambda r: (r.get("symbol") != q, not str(r.get("symbol", "")).startswith(q)))
        return [
            SymbolInfo(
                self.full(r["symbol"]), r.get("cmpyNm") or r["symbol"], "stock",
                "etf" if r.get("etfYn") == "1" else "equity", "PSE", "PHP",
            )
            for r in rows[:limit]
            if r.get("symbol")
        ]

    async def _resolve(self, ticker: str) -> tuple[str, str]:
        ticker = ticker.upper()
        if ticker in self._ids:
            return self._ids[ticker]
        async with self._lock:
            if ticker in self._ids:
                return self._ids[ticker]
            match = next((r for r in await self._search_raw(ticker) if r.get("symbol", "").upper() == ticker), None)
            if match is None:
                raise LookupError(f"unknown PSE symbol {ticker!r}")
            cmpy = str(match["cmpyId"])
            r = await self.client.get("/companyPage/stockData.do", params={"cmpy_id": cmpy})
            r.raise_for_status()
            select = re.search(r"<select[^>]*security_id[^>]*>(.*?)</select>", r.text, re.DOTALL)
            options = _OPTION.findall(select.group(1)) if select else []
            sec = next((v for v, name in options if name.upper() == ticker), options[0][0] if options else None)
            if sec is None:
                raise LookupError(f"no security id for PSE symbol {ticker!r}")
            self._ids[ticker] = (cmpy, sec)
            return self._ids[ticker]

    async def _daily(self, ticker: str, start: datetime, end: datetime) -> list[Bar]:
        cmpy, sec = await self._resolve(ticker)
        r = await self.client.post(
            "/common/DisclosureCht.ax",
            json={
                "cmpy_id": cmpy,
                "security_id": sec,
                "startDate": start.strftime("%m-%d-%Y"),
                "endDate": end.strftime("%m-%d-%Y"),
            },
        )
        r.raise_for_status()
        bars = []
        for row in (r.json() or {}).get("chartData") or []:
            day = datetime.strptime(row["CHART_DATE"], "%b %d, %Y %H:%M:%S").replace(tzinfo=UTC)
            bars.append(
                Bar(int(day.timestamp() * 1000), float(row["OPEN"]), float(row["HIGH"]), float(row["LOW"]),
                    float(row["CLOSE"]), float(row.get("VALUE") or 0))
            )
        return sorted(bars, key=lambda b: b.time)

    async def bars(self, ticker: str, tf: str, *, end: int | None = None, limit: int = 500) -> list[Bar]:
        if tf not in self.timeframes:
            raise ValueError(f"PSE data is daily only (requested {tf})")
        end_dt = datetime.fromtimestamp(end / 1000, UTC) - timedelta(days=1) if end else datetime.now(UTC)
        days_needed = int(limit * (1.5 if tf == "1d" else 7.5)) + 10
        out: dict[int, Bar] = {}
        cursor = end_dt
        floor = end_dt - timedelta(days=days_needed)
        while cursor > floor:
            start = max(floor, cursor - timedelta(days=CHUNK_DAYS))
            chunk = await self._daily(ticker, start, cursor)
            for b in chunk:
                out[b.time] = b
            if not chunk:
                break
            cursor = start - timedelta(days=1)
        bars = sorted(out.values(), key=lambda b: b.time)
        if tf == "1w":
            bars = resample(bars, "1w")
        if end is not None:
            bars = [b for b in bars if b.time < end]
        return bars[-limit:]

    async def quotes(self, tickers: list[str]) -> dict[str, Quote]:
        sem = asyncio.Semaphore(4)
        now = datetime.now(UTC)

        async def one(t: str) -> tuple[str, Quote | None]:
            async with sem:
                try:
                    bars = await self._daily(t, now - timedelta(days=14), now)
                except Exception as exc:
                    logger.warning("PSE quote %s failed: %s", t, exc)
                    return t, None
            if not bars:
                return t, None
            last, prev = bars[-1], bars[-2] if len(bars) > 1 else None
            change = last.close - prev.close if prev else None
            pct = change / prev.close * 100 if prev and change is not None and prev.close else None
            return t, Quote(self.full(t), last.close, change, pct, last.volume, int(time.time() * 1000))

        results = await asyncio.gather(*(one(t) for t in tickers))
        return {t: q for t, q in results if q is not None}
