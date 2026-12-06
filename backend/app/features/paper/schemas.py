from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import CamelModel
from app.features.paper.service import MAX_LEVERAGE

Side = Literal["buy", "sell"]
OrderType = Literal["market", "limit", "stop"]
MarginMode = Literal["isolated", "cross"]


class AccountOut(CamelModel):
    initial_balance: float
    balance: float
    fee_rate: float
    used_margin: float
    reserved_margin: float
    available: float
    realized_pnl: float
    open_positions: int
    pending_orders: int
    reset_at: datetime


class AccountReset(CamelModel):
    initial_balance: float = Field(default=10_000, gt=0, le=1e12)
    fee_rate: float | None = Field(default=None, ge=0, le=0.01)


class AccountUpdate(CamelModel):
    fee_rate: float = Field(ge=0, le=0.01)


class OrderCreate(CamelModel):
    symbol: str = Field(min_length=3, max_length=80)
    side: Side
    order_type: OrderType = "market"
    quantity: float = Field(gt=0)
    price: float | None = Field(default=None, gt=0)
    leverage: int = Field(default=1, ge=1, le=MAX_LEVERAGE)
    margin_mode: MarginMode = "isolated"
    stop_loss: float | None = Field(default=None, gt=0)
    take_profit: float | None = Field(default=None, gt=0)
    note: str = Field(default="", max_length=500)


class OrderOut(CamelModel):
    id: int
    symbol: str
    side: Side
    order_type: OrderType
    quantity: float
    price: float | None
    leverage: int
    margin_mode: MarginMode
    stop_loss: float | None
    take_profit: float | None
    note: str
    status: str
    fill_price: float | None
    filled_at: datetime | None
    position_id: int | None
    reject_reason: str | None
    created_at: datetime


class PositionOut(CamelModel):
    id: int
    symbol: str
    side: Literal["long", "short"]
    quantity: float
    entry_price: float
    leverage: int
    margin_mode: MarginMode
    margin: float
    entry_fee: float
    # Isolated: fixed. Cross: estimated from the current balance and the other positions' marks.
    liquidation_price: float | None
    stop_loss: float | None
    take_profit: float | None
    note: str
    opened_at: datetime
    # Server-side mark, when a live price is known; the UI also prices positions from live quotes.
    mark_price: float | None = None
    unrealized_pnl: float | None = None


class PositionUpdate(CamelModel):
    """Omit a field to keep it; send null to remove that stop or target."""

    stop_loss: float | None = Field(default=None, gt=0)
    take_profit: float | None = Field(default=None, gt=0)
    note: str | None = Field(default=None, max_length=500)


class PositionClose(CamelModel):
    quantity: float | None = Field(default=None, gt=0)  # omit to close everything


class TradeOut(CamelModel):
    id: int
    position_id: int
    symbol: str
    side: Literal["long", "short"]
    quantity: float
    entry_price: float
    exit_price: float
    leverage: int
    margin_mode: MarginMode
    margin: float
    gross_pnl: float
    fees: float
    net_pnl: float
    reason: str
    note: str
    opened_at: datetime
    closed_at: datetime


class TradeUpdate(CamelModel):
    note: str = Field(max_length=2000)


class GroupStats(CamelModel):
    trades: int
    wins: int
    losses: int
    win_rate: float | None
    net_pnl: float
    gross_profit: float
    gross_loss: float
    profit_factor: float | None
    avg_trade: float | None
    avg_win: float | None
    avg_loss: float | None
    largest_win: float | None
    largest_loss: float | None


class SymbolStats(GroupStats):
    symbol: str


class EquityPoint(CamelModel):
    time: int
    equity: float
    drawdown: float
    pnl: float


class DailyPnl(CamelModel):
    time: int
    pnl: float
    trades: int


class StatsOut(GroupStats):
    initial_balance: float
    realized_equity: float
    return_pct: float | None
    fees: float
    max_drawdown: float
    max_drawdown_pct: float
    payoff_ratio: float | None
    expectancy: float | None
    avg_hold_seconds: float | None
    avg_leverage: float | None
    avg_return_on_margin: float | None
    best_return_on_margin: float | None
    worst_return_on_margin: float | None
    max_consecutive_wins: int
    max_consecutive_losses: int
    current_streak: int
    long: GroupStats
    short: GroupStats
    by_symbol: list[SymbolStats]
    exits: dict[str, int]
    equity: list[EquityPoint]
    daily: list[DailyPnl]
