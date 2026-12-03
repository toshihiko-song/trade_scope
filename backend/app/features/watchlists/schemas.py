from pydantic import Field

from app.core.schemas import CamelModel


class WatchlistItemOut(CamelModel):
    id: int
    symbol: str
    position: int


class WatchlistOut(CamelModel):
    id: int
    name: str
    position: int
    items: list[WatchlistItemOut]


class WatchlistCreate(CamelModel):
    name: str = Field(min_length=1, max_length=80)
    symbols: list[str] = Field(default_factory=list)


class WatchlistRename(CamelModel):
    name: str = Field(min_length=1, max_length=80)


class ItemCreate(CamelModel):
    symbol: str = Field(min_length=3, max_length=80, pattern=r"^[A-Za-z0-9_]+:.+$")


class Reorder(CamelModel):
    ids: list[int]
