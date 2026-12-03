from typing import Any, Literal

from pydantic import Field

from app.core.schemas import CamelModel


class StrategyOverrides(CamelModel):
    """Strategy properties set in the tester; anything left out keeps the script's strategy() value."""

    initial_capital: float | None = Field(default=None, gt=0)
    qty_type: Literal["fixed", "cash", "percent_of_equity"] | None = None
    qty_value: float | None = Field(default=None, gt=0)
    pyramiding: int | None = Field(default=None, ge=0, le=100)
    commission_type: Literal["percent", "cash_per_contract", "cash_per_order"] | None = None
    commission_value: float | None = Field(default=None, ge=0)
    slippage: int | None = Field(default=None, ge=0)
    process_orders_on_close: bool | None = None


class BacktestRequest(CamelModel):
    script_id: int | None = None
    source: str | None = Field(default=None, max_length=200_000)  # unsaved editor contents
    symbol: str
    timeframe: str = "1h"
    inputs: dict[str, Any] = Field(default_factory=dict)
    # First bar time (ms) to trade from; earlier bars only warm the script up. None = as far back as allowed.
    start: int | None = None
    overrides: StrategyOverrides = Field(default_factory=StrategyOverrides)
