"""Paging backwards through an exchange that caps page size (MEXC returns at most 500 rows)."""

import itertools
from typing import Any

from app.features.market.providers.base import Bar
from app.features.market.providers.ccxt_provider import CcxtProvider

HOUR = 3_600_000
NOW = 2_000 * HOUR
CLOCK = NOW + HOUR // 2  # the current hourly bar opened at NOW and is still forming


class CappedExchange(CcxtProvider):
    """Returns the oldest `cap` rows from `since`, like MEXC does when asked for more."""

    def __init__(self, cap: int, missing: set[int] | None = None) -> None:
        super().__init__("fake", pool=None)  # type: ignore[arg-type]
        self.cap = cap
        self.missing = missing or set()
        self.calls = 0

    @property
    def exchange(self) -> Any:
        class Clock:
            @staticmethod
            def milliseconds() -> int:
                return CLOCK

        return Clock()

    async def _fetch(self, ticker: str, tf: str, since: int | None, limit: int) -> list[Bar]:
        self.calls += 1
        rows = min(limit, self.cap)
        if since is None:  # latest rows
            times = [t for t in range(0, NOW + 1, HOUR) if t not in self.missing][-rows:]
        else:  # oldest rows from `since`, aligned to whole bars
            first = -(-since // HOUR) * HOUR
            times = [t for t in range(first, NOW + 1, HOUR) if t not in self.missing][:rows]
        return [Bar(t, 1, 1, 1, 1, 1) for t in times]


async def test_range_has_no_holes_when_the_exchange_caps_pages() -> None:
    provider = CappedExchange(cap=500)
    bars = await provider._range("BTC/USDT", "1h", NOW, 1800)
    times = [b.time for b in bars]
    assert len(times) == 1800
    assert all(b - a == HOUR for a, b in itertools.pairwise(times))
    assert times[-1] == NOW - HOUR


async def test_latest_range_with_a_forming_bar_needs_few_requests() -> None:
    provider = CappedExchange(cap=500)
    bars = await provider._range("BTC/USDT", "1h", None, 1800)
    times = [b.time for b in bars]
    assert len(times) == 1800 and times[-1] == NOW
    assert all(b - a == HOUR for a, b in itertools.pairwise(times))
    assert provider.calls <= 6  # 4 pages + one cap discovery, not one request per bar


async def test_range_terminates_on_genuinely_missing_bars() -> None:
    provider = CappedExchange(cap=500, missing={NOW - 3 * HOUR, NOW - 700 * HOUR})
    bars = await provider._range("BTC/USDT", "1h", NOW, 1000)
    assert len(bars) == 1000
    assert provider.calls < 20
