import math
import os
import tempfile
from pathlib import Path

# Isolate tests: temp database, no background streams. Must run before `app` is imported.
_tmp = Path(tempfile.mkdtemp(prefix="tradescope-test-"))
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp / 'test.db'}"
os.environ["BACKGROUND_ENABLED"] = "false"

import pytest
from fastapi.testclient import TestClient

from app.features.market.providers.base import Bar, Provider, Quote, SymbolInfo
from app.features.market.providers.registry import registry
from app.features.scripts.pinelite.runtime import BarData

START = 1_700_000_000_000
HOUR = 3_600_000


def make_bars(n: int = 300, seed: int = 7) -> list[Bar]:
    import random

    rnd = random.Random(seed)
    out, price = [], 100.0
    for i in range(n):
        o = price
        c = max(1.0, o + 3 * math.sin(i / 9) + rnd.uniform(-1.5, 1.5))
        h = max(o, c) + rnd.uniform(0, 1.2)
        lo = min(o, c) - rnd.uniform(0, 1.2)
        out.append(Bar(START + i * HOUR, o, h, lo, c, rnd.uniform(500, 1500)))
        price = c
    return out


def to_bardata(bars: list[Bar]) -> BarData:
    return BarData([b.time for b in bars], [b.open for b in bars], [b.high for b in bars],
                   [b.low for b in bars], [b.close for b in bars], [b.volume for b in bars])


class FakeProvider(Provider):
    prefix = "FAKE"

    def __init__(self) -> None:
        self.data = make_bars(400)

    @property
    def timeframes(self) -> list[str]:
        return ["1h", "1d"]

    async def search(self, query: str, limit: int = 20) -> list[SymbolInfo]:
        return [SymbolInfo("FAKE:TEST", "Test", "crypto", "spot", "FAKE")]

    async def bars(self, ticker: str, tf: str, *, end: int | None = None, limit: int = 500) -> list[Bar]:
        data = [b for b in self.data if end is None or b.time < end]
        return data[-limit:]

    async def quotes(self, tickers: list[str]) -> dict[str, Quote]:
        return {t: Quote(self.full(t), self.data[-1].close, 1.0, 0.5, 100.0, self.data[-1].time) for t in tickers}


@pytest.fixture(scope="session", autouse=True)
def fake_provider() -> FakeProvider:
    provider = FakeProvider()
    registry._fixed["FAKE"] = provider
    return provider


@pytest.fixture(scope="session")
def client() -> TestClient:
    from app.main import app

    with TestClient(app) as c:
        yield c
