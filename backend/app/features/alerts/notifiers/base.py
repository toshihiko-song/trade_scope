from dataclasses import dataclass
from typing import Protocol

from app.features.settings.schemas import Preferences


@dataclass(frozen=True, slots=True)
class Notification:
    title: str
    message: str
    symbol: str | None = None
    price: float | None = None
    alert_id: int | None = None


class NotifierError(Exception):
    pass


class Notifier(Protocol):
    channel: str

    def configured(self, prefs: Preferences) -> bool: ...

    async def send(self, note: Notification, prefs: Preferences) -> None:
        """Deliver or raise NotifierError."""
        ...
