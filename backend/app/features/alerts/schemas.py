from datetime import datetime
from typing import Any, Literal

from pydantic import Field, model_validator

from app.core.schemas import CamelModel

Kind = Literal["price", "drawing", "change", "script"]
Operator = Literal["crossing", "crossing_up", "crossing_down", "greater_than", "less_than", "up", "down", "either"]
Frequency = Literal["once", "once_per_bar", "once_per_bar_close", "every_time"]
Channel = Literal["inapp", "telegram", "discord", "desktop", "email"]


class AlertBase(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    symbol: str = Field(min_length=3, max_length=80)
    timeframe: str = "1m"
    kind: Kind
    operator: Operator = "crossing"
    value: float | None = None
    bars: int | None = Field(default=None, ge=1, le=1000)
    drawing_id: str | None = None
    script_id: int | None = None
    script_inputs: dict[str, Any] | None = None
    condition_id: str | None = None
    frequency: Frequency = "once"
    cooldown_seconds: int = Field(default=60, ge=0, le=86_400)
    channels: list[Channel] = Field(default_factory=lambda: ["inapp"])
    message: str = Field(default="", max_length=2000)
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def _check(self) -> "AlertBase":
        if self.kind == "price" and self.value is None:
            raise ValueError("price alerts need a value")
        if self.kind == "drawing" and not self.drawing_id:
            raise ValueError("drawing alerts need a drawingId")
        if self.kind == "change" and (self.value is None or not self.bars):
            raise ValueError("change alerts need a percent value and a bar count")
        if self.kind == "script" and (self.script_id is None or not self.condition_id):
            raise ValueError("script alerts need a scriptId and a conditionId")
        return self


class AlertCreate(AlertBase):
    pass


class AlertUpdate(CamelModel):
    name: str | None = None
    operator: Operator | None = None
    value: float | None = None
    bars: int | None = None
    frequency: Frequency | None = None
    cooldown_seconds: int | None = None
    channels: list[Channel] | None = None
    message: str | None = None
    expires_at: datetime | None = None
    active: bool | None = None


class AlertOut(AlertBase):
    id: int
    active: bool
    status: str
    last_error: str | None
    trigger_count: int
    last_triggered_at: datetime | None
    created_at: datetime


class AlertEventOut(CamelModel):
    id: int
    alert_id: int | None
    alert_name: str
    symbol: str
    price: float | None
    message: str
    deliveries: dict[str, str]
    created_at: datetime


class NotifierTest(CamelModel):
    channel: Channel
