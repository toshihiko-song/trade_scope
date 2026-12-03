"""CCXT exchange factory (ported from mext_trading_bot's `ccxt_client.py`, generalised).

Kept from the old bot:
- browser-like headers so MEXC's WAF does not block requests;
- the API domain override (`mexc.co` mirrors `mexc.com`, which is blocked on some networks);
- an optional HTTP/SOCKS proxy;
- CCXT error translation into our own error types.

New: any CCXT exchange id, async + streaming (`ccxt.pro`, bundled with ccxt), one shared
instance per exchange. API keys are optional and unused in Phase 1 (market data is public).
"""

import logging
from typing import Any

import ccxt.pro as ccxtpro
from ccxt.base import errors as ccxt_errors

from app.core.config import get_settings

logger = logging.getLogger(__name__)

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}


class ExchangeError(Exception):
    pass


class ExchangeNetworkError(ExchangeError):
    pass


class ExchangeRateLimitError(ExchangeError):
    pass


class UnknownExchangeError(ExchangeError):
    pass


def translate(exc: Exception) -> ExchangeError:
    if isinstance(exc, ccxt_errors.RateLimitExceeded | ccxt_errors.DDoSProtection):
        return ExchangeRateLimitError(str(exc))
    if isinstance(exc, ccxt_errors.NetworkError):
        return ExchangeNetworkError(str(exc))
    return ExchangeError(str(exc))


def _replace_domain(value: Any, old: str, new: str) -> Any:
    if isinstance(value, dict):
        return {k: _replace_domain(v, old, new) for k, v in value.items()}
    if isinstance(value, list):
        return [_replace_domain(v, old, new) for v in value]
    if isinstance(value, str):
        return value.replace(old, new)
    return value


def supported_exchanges() -> list[str]:
    return list(ccxtpro.exchanges)


def build_exchange(
    exchange_id: str,
    *,
    api_key: str | None = None,
    api_secret: str | None = None,
    proxy: str | None = None,
    domain: str | None = None,
) -> Any:
    exchange_id = exchange_id.lower()
    cls = getattr(ccxtpro, exchange_id, None)
    if cls is None:
        raise UnknownExchangeError(f"unknown exchange {exchange_id!r}")
    config: dict[str, Any] = {
        "enableRateLimit": True,
        "headers": dict(BROWSER_HEADERS),
        "options": {"defaultType": "spot"},
    }
    if api_key and api_secret:
        config["apiKey"] = api_key
        config["secret"] = api_secret
    if proxy:
        config["socksProxy" if proxy.startswith("socks") else "httpsProxy"] = proxy
    exchange = cls(config)
    if exchange_id == "mexc" and domain and domain != "mexc.com":
        exchange.urls["api"] = _replace_domain(exchange.urls["api"], "mexc.com", domain)
    return exchange


class ExchangePool:
    """One lazily created CCXT instance per exchange id, shared by REST and streaming calls."""

    def __init__(self) -> None:
        self._exchanges: dict[str, Any] = {}
        self._markets_loaded: set[str] = set()

    def get(self, exchange_id: str) -> Any:
        exchange_id = exchange_id.lower()
        if exchange_id not in self._exchanges:
            s = get_settings()
            self._exchanges[exchange_id] = build_exchange(
                exchange_id, proxy=s.http_proxy, domain=s.mexc_domain if exchange_id == "mexc" else None
            )
        return self._exchanges[exchange_id]

    async def markets(self, exchange_id: str, reload: bool = False) -> dict[str, Any]:
        exchange = self.get(exchange_id)
        try:
            markets: dict[str, Any] = await exchange.load_markets(reload or exchange_id not in self._markets_loaded)
        except ccxt_errors.BaseError as exc:
            raise translate(exc) from exc
        self._markets_loaded.add(exchange_id.lower())
        return markets

    async def aclose(self) -> None:
        for exchange in self._exchanges.values():
            try:
                await exchange.close()
            except Exception:
                logger.debug("closing exchange failed", exc_info=True)
        self._exchanges.clear()
        self._markets_loaded.clear()


pool = ExchangePool()
