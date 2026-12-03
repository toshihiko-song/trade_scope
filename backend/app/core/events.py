"""Tiny in-process pub/sub used to push server events (alerts, etc.) to WebSocket clients."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

logger = logging.getLogger(__name__)

Handler = Callable[[dict[str, Any]], Awaitable[None]]


class EventBus:
    def __init__(self) -> None:
        self._handlers: set[Handler] = set()

    def subscribe(self, handler: Handler) -> Callable[[], None]:
        self._handlers.add(handler)
        return lambda: self._handlers.discard(handler)

    async def publish(self, event: dict[str, Any]) -> None:
        for handler in list(self._handlers):
            try:
                await handler(event)
            except Exception:  # one broken client must not affect others
                logger.debug("event handler failed", exc_info=True)

    def publish_nowait(self, event: dict[str, Any]) -> None:
        asyncio.get_running_loop().create_task(self.publish(event))


bus = EventBus()
