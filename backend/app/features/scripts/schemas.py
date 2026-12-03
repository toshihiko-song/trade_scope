from datetime import datetime
from typing import Any

from pydantic import Field

from app.core.schemas import CamelModel


class ScriptOut(CamelModel):
    id: int
    name: str
    source: str
    preset: bool
    updated_at: datetime


class ScriptCreate(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    source: str = Field(max_length=200_000)


class ScriptUpdate(CamelModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    source: str | None = Field(default=None, max_length=200_000)


class RunRequest(CamelModel):
    source: str | None = Field(default=None, max_length=200_000)  # ad-hoc run (editor) when no id
    symbol: str
    timeframe: str = "1h"
    inputs: dict[str, Any] = Field(default_factory=dict)
    limit: int = Field(default=1000, ge=10, le=5000)
    # Oldest bar time (ms) the chart has loaded; the run then covers everything from there to now.
    start: int | None = None
