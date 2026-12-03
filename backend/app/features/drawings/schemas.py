from typing import Any

from pydantic import Field

from app.core.schemas import CamelModel


class Point(CamelModel):
    timestamp: int | None = None
    value: float | None = None
    data_index: int | None = None


class DrawingIn(CamelModel):
    symbol: str = Field(min_length=3, max_length=80)
    kind: str = Field(min_length=1, max_length=48)
    points: list[Point]
    styles: dict[str, Any] | None = None
    extend_data: Any = None
    locked: bool = False
    visible: bool = True


class DrawingOut(DrawingIn):
    id: str
