"""Routes full symbols (`PREFIX:ticker`) to providers.

`US:` → Yahoo, `PSE:` → PSE Edge, any CCXT exchange id (`MEXC:`, `BINANCE:`, …) → CCXT.
"""

from app.core.config import get_settings
from app.features.exchange.ccxt_client import pool, supported_exchanges
from app.features.market.providers.base import Provider
from app.features.market.providers.ccxt_provider import CcxtProvider
from app.features.market.providers.pse_provider import PseProvider
from app.features.market.providers.yahoo_provider import YahooProvider


class UnknownSymbolError(ValueError):
    pass


class ProviderRegistry:
    def __init__(self) -> None:
        s = get_settings()
        self._fixed: dict[str, Provider] = {
            "US": YahooProvider(quote_interval=s.stock_quote_interval),
            "PSE": PseProvider(quote_interval=s.pse_quote_interval),
        }
        self._ccxt: dict[str, CcxtProvider] = {}
        self._ccxt_ids = {e.upper() for e in supported_exchanges()}

    def by_prefix(self, prefix: str) -> Provider:
        prefix = prefix.upper()
        if prefix in self._fixed:
            return self._fixed[prefix]
        if prefix in self._ccxt_ids:
            if prefix not in self._ccxt:
                self._ccxt[prefix] = CcxtProvider(prefix, pool, get_settings().crypto_quote_interval)
            return self._ccxt[prefix]
        raise UnknownSymbolError(f"unknown market prefix {prefix!r}")

    def resolve(self, symbol: str) -> tuple[Provider, str]:
        prefix, sep, ticker = symbol.partition(":")
        if not sep or not ticker:
            raise UnknownSymbolError(f"symbol must look like PREFIX:TICKER, got {symbol!r}")
        return self.by_prefix(prefix), ticker

    async def aclose(self) -> None:
        pse = self._fixed["PSE"]
        if isinstance(pse, PseProvider):
            await pse.aclose()
        await pool.aclose()


registry = ProviderRegistry()
