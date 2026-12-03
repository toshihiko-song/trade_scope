"""Phase 2 seam: order execution interface. Not wired into anything yet.

Paper is the default and the only mode Phase 2 will start with; a live executor (CCXT,
MEXC first) will only be constructed when `LIVE_TRADING_ENABLED=true` and keys are set.
"""

from dataclasses import dataclass
from typing import Literal, Protocol

from app.core.config import get_settings

TradingMode = Literal["paper", "live"]


@dataclass(frozen=True, slots=True)
class OrderRequest:
    mode: TradingMode
    symbol: str  # e.g. "MEXC:BTC/USDT:USDT"
    side: Literal["buy", "sell"]
    quantity: float
    client_order_id: str
    order_type: Literal["market", "limit", "stop"] = "market"
    price: float | None = None
    reduce_only: bool = False
    leverage: int = 1


@dataclass(frozen=True, slots=True)
class OrderFill:
    status: Literal["filled", "partially_filled", "rejected", "canceled", "submitted"]
    filled_quantity: float = 0.0
    average_price: float | None = None
    fee: float = 0.0
    exchange_order_id: str | None = None
    error: str | None = None


class ExecutionEngine(Protocol):
    mode: TradingMode

    async def execute(self, request: OrderRequest) -> OrderFill: ...


def active_mode() -> TradingMode:
    s = get_settings()
    return "live" if s.trading_mode == "live" and s.live_trading_enabled else "paper"
