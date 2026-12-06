"""Paper trading tables.

One account (id 1). Every filled entry opens its own position ("ticket" style), in isolated or
cross margin (see service.py for the rules). Closing all or part of a position writes a PaperTrade
row; those rows are the trade history and feed the stats.
"""

from datetime import datetime

from sqlalchemy import Connection, Float, Integer, String, Text, inspect, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, TimestampMixin, UTCDateTime, utcnow


class PaperAccount(TimestampMixin, Base):
    __tablename__ = "paper_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    initial_balance: Mapped[float] = mapped_column(Float)
    # Wallet balance: cash including the margin locked in open positions. Excludes unrealized P&L.
    balance: Mapped[float] = mapped_column(Float)
    fee_rate: Mapped[float] = mapped_column(Float)  # charged on notional, on entry and on exit
    reset_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PaperPosition(Base):
    __tablename__ = "paper_positions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    symbol: Mapped[str] = mapped_column(String(80), index=True)
    side: Mapped[str] = mapped_column(String(8))  # long | short
    quantity: Mapped[float] = mapped_column(Float)
    entry_price: Mapped[float] = mapped_column(Float)
    leverage: Mapped[int] = mapped_column(Integer)
    margin_mode: Mapped[str] = mapped_column(String(8), default="isolated", server_default="isolated")  # or cross
    margin: Mapped[float] = mapped_column(Float)  # still locked for the remaining quantity
    entry_fee: Mapped[float] = mapped_column(Float)  # still unattributed to a closed trade
    liquidation_price: Mapped[float] = mapped_column(Float)  # isolated only; cross is estimated live
    stop_loss: Mapped[float | None] = mapped_column(Float, nullable=True)
    take_profit: Mapped[float | None] = mapped_column(Float, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")
    opened_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PaperOrder(TimestampMixin, Base):
    """An entry order. Market orders fill at once; limit and stop orders wait for the price."""

    __tablename__ = "paper_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    symbol: Mapped[str] = mapped_column(String(80), index=True)
    side: Mapped[str] = mapped_column(String(8))  # buy | sell
    order_type: Mapped[str] = mapped_column(String(8))  # market | limit | stop
    quantity: Mapped[float] = mapped_column(Float)
    price: Mapped[float | None] = mapped_column(Float, nullable=True)  # limit or stop trigger price
    leverage: Mapped[int] = mapped_column(Integer)
    margin_mode: Mapped[str] = mapped_column(String(8), default="isolated", server_default="isolated")  # or cross
    stop_loss: Mapped[float | None] = mapped_column(Float, nullable=True)
    take_profit: Mapped[float | None] = mapped_column(Float, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")
    # pending | filled | canceled | rejected
    status: Mapped[str] = mapped_column(String(12), default="pending", index=True)
    fill_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    filled_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    position_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class PaperTrade(Base):
    """A closed slice of a position: the whole position, or the part a partial close took."""

    __tablename__ = "paper_trades"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    position_id: Mapped[int] = mapped_column(Integer, index=True)
    symbol: Mapped[str] = mapped_column(String(80), index=True)
    side: Mapped[str] = mapped_column(String(8))
    quantity: Mapped[float] = mapped_column(Float)
    entry_price: Mapped[float] = mapped_column(Float)
    exit_price: Mapped[float] = mapped_column(Float)
    leverage: Mapped[int] = mapped_column(Integer)
    margin_mode: Mapped[str] = mapped_column(String(8), default="isolated", server_default="isolated")  # or cross
    margin: Mapped[float] = mapped_column(Float)
    gross_pnl: Mapped[float] = mapped_column(Float)
    fees: Mapped[float] = mapped_column(Float)  # entry share + exit
    net_pnl: Mapped[float] = mapped_column(Float)
    # manual | stop_loss | take_profit | liquidation
    reason: Mapped[str] = mapped_column(String(16))
    note: Mapped[str] = mapped_column(Text, default="")
    opened_at: Mapped[datetime] = mapped_column(UTCDateTime)
    closed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


# Columns added after the tables first shipped: (table, column, DDL). create_all() never alters an
# existing table, so these are added in place on startup.
_ADDED_COLUMNS = [
    (table, "margin_mode", "VARCHAR(8) NOT NULL DEFAULT 'isolated'")
    for table in ("paper_positions", "paper_orders", "paper_trades")
]


def migrate(conn: Connection) -> None:
    for table, column, ddl in _ADDED_COLUMNS:
        existing = {c["name"] for c in inspect(conn).get_columns(table)}
        if column not in existing:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
