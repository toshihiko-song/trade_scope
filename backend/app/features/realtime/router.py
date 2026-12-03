"""WebSocket gateway.

Client → server: {"op": "sub_bars"|"unsub_bars", "symbol", "tf"} · {"op": "sub_quotes", "symbols": [...]}
                 · {"op": "ping"}
Server → client: {"type": "bar", "symbol", "tf", "bar"} · {"type": "quotes", "data": [...]}
                 · {"type": "alert", ...} · {"type": "alerts_changed"} · {"type": "error", "message"} · {"type": "pong"}
"""

import asyncio
import contextlib
import logging
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.events import bus
from app.features.market.live import bar_streams, quote_streams
from app.features.market.providers.base import Bar, Quote
from app.features.market.service import market

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_BAR_SUBS = 16
MAX_QUOTE_SYMBOLS = 2000


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    lock = asyncio.Lock()
    open_ = True

    async def send(msg: dict[str, Any]) -> None:
        if not open_:
            return
        async with lock:
            await ws.send_json(msg)

    async def on_bar(symbol: str, tf: str, bar: Bar) -> None:
        await send({"type": "bar", "symbol": symbol, "tf": tf, "bar": bar.to_dict()})

    async def on_quotes(quotes: list[Quote]) -> None:
        await send({"type": "quotes", "data": [q.to_dict() for q in quotes]})

    bar_subs: dict[tuple[str, str], Callable[[], None]] = {}
    quote_sub: int | None = None
    unsubscribe_bus = bus.subscribe(send)
    try:
        while True:
            msg = await ws.receive_json()
            op = msg.get("op")
            if op == "sub_bars":
                symbol, tf = str(msg.get("symbol", "")), str(msg.get("tf", ""))
                key = (symbol, tf)
                if key in bar_subs:
                    continue
                try:
                    provider, _ = market.provider(symbol)
                    if tf not in provider.timeframes:
                        raise ValueError(f"{tf} is not available for {symbol}")
                except ValueError as exc:
                    await send({"type": "error", "message": str(exc)})
                    continue
                if len(bar_subs) >= MAX_BAR_SUBS:
                    oldest = next(iter(bar_subs))
                    bar_subs.pop(oldest)()
                bar_subs[key] = bar_streams.subscribe(symbol, tf, on_bar)
                last = bar_streams.last.get(key)
                if last is not None:
                    await on_bar(symbol, tf, last)
            elif op == "unsub_bars":
                unsub = bar_subs.pop((str(msg.get("symbol", "")), str(msg.get("tf", ""))), None)
                if unsub:
                    unsub()
            elif op == "sub_quotes":
                symbols = {str(s) for s in (msg.get("symbols") or [])[:MAX_QUOTE_SYMBOLS]}
                if quote_sub is None:
                    quote_sub = quote_streams.subscribe(symbols, on_quotes)
                else:
                    quote_streams.update(quote_sub, symbols)
                cached = [q for s, q in quote_streams.last.items() if s in symbols]
                if cached:
                    await on_quotes(cached)
            elif op == "ping":
                await send({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.debug("websocket closed with error", exc_info=True)
    finally:
        open_ = False
        unsubscribe_bus()
        for unsub in bar_subs.values():
            unsub()
        if quote_sub is not None:
            quote_streams.unsubscribe(quote_sub)
        with contextlib.suppress(Exception):
            await ws.close()
