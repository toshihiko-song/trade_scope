from typing import Any

from sqlalchemy import JSON, Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, TimestampMixin


class Drawing(TimestampMixin, Base):
    """A chart overlay. Stored per symbol (shared across timeframes), unlimited count."""

    __tablename__ = "drawings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # client-generated id
    symbol: Mapped[str] = mapped_column(String(80), index=True)
    kind: Mapped[str] = mapped_column(String(48))  # chart overlay name, e.g. "segment", "fibonacciLine"
    points: Mapped[list[dict[str, Any]]] = mapped_column(JSON)  # [{timestamp, value}]
    styles: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    extend_data: Mapped[Any] = mapped_column(JSON, nullable=True)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    visible: Mapped[bool] = mapped_column(Boolean, default=True)
