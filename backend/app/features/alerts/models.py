from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, TimestampMixin, UTCDateTime, utcnow


class Alert(TimestampMixin, Base):
    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    symbol: Mapped[str] = mapped_column(String(80), index=True)
    timeframe: Mapped[str] = mapped_column(String(8), default="1m")
    # price | drawing | change | script
    kind: Mapped[str] = mapped_column(String(16))
    # crossing | crossing_up | crossing_down | greater_than | less_than (price/drawing); up | down | either (change)
    operator: Mapped[str] = mapped_column(String(16), default="crossing")
    value: Mapped[float | None] = mapped_column(Float, nullable=True)  # price level or % for change
    bars: Mapped[int | None] = mapped_column(Integer, nullable=True)  # lookback for change alerts
    drawing_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    script_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    script_inputs: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    condition_id: Mapped[str | None] = mapped_column(String(32), nullable=True)  # alertcondition id or "alert()"
    # once | once_per_bar | once_per_bar_close | every_time
    frequency: Mapped[str] = mapped_column(String(24), default="once")
    cooldown_seconds: Mapped[int] = mapped_column(Integer, default=60)
    channels: Mapped[list[str]] = mapped_column(JSON, default=lambda: ["inapp"])
    message: Mapped[str] = mapped_column(Text, default="")
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # active | triggered | expired | paused | error
    status: Mapped[str] = mapped_column(String(16), default="active")
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    trigger_count: Mapped[int] = mapped_column(Integer, default=0)
    last_triggered_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class AlertEvent(Base):
    __tablename__ = "alert_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alert_id: Mapped[int | None] = mapped_column(ForeignKey("alerts.id", ondelete="SET NULL"), index=True)
    alert_name: Mapped[str] = mapped_column(String(120))
    symbol: Mapped[str] = mapped_column(String(80))
    price: Mapped[float | None] = mapped_column(Float, nullable=True)
    message: Mapped[str] = mapped_column(Text)
    deliveries: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)  # channel -> "ok" | error text
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
