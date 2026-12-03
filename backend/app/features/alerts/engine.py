"""Alert engine: subscribes to live bar streams for every active alert and fires notifications."""

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select

from app.core.db import session_scope, utcnow
from app.core.events import bus
from app.features.alerts.conditions import check_change, check_level, describe, drawing_level, render
from app.features.alerts.models import Alert, AlertEvent
from app.features.alerts.notifiers.base import Notification
from app.features.alerts.notifiers.channels import dispatch
from app.features.drawings.models import Drawing
from app.features.market.live import BarStreams, bar_streams
from app.features.market.providers.base import Bar
from app.features.market.service import MarketService, market
from app.features.scripts.models import Script
from app.features.scripts.service import execute
from app.features.settings.service import load_preferences

logger = logging.getLogger(__name__)

RESYNC_SECONDS = 30
SCRIPT_THROTTLE_SECONDS = 15
SCRIPT_BARS = 500


@dataclass(slots=True)
class Snapshot:
    """Detached copy of an alert row (+ what it references)."""

    id: int
    name: str
    symbol: str
    timeframe: str
    kind: str
    operator: str
    value: float | None
    bars: int | None
    frequency: str
    cooldown: int
    channels: list[str]
    message: str
    expires_at: datetime | None
    drawing_kind: str | None = None
    drawing_points: list[dict[str, Any]] | None = None
    script_source: str | None = None
    script_inputs: dict[str, Any] | None = None
    condition_id: str | None = None


@dataclass(slots=True)
class State:
    prev_price: float | None = None
    prev_level: float | None = None
    bar_time: int | None = None
    last_bar: Bar | None = None
    last_fire_bar: int | None = None
    last_fire_at: float = 0.0
    closes: dict[int, float] = field(default_factory=dict)
    script_ran_at: float = 0.0
    script_busy: bool = False


def _snapshot(alert: Alert, session: Any) -> Snapshot:
    snap = Snapshot(
        alert.id, alert.name, alert.symbol, alert.timeframe, alert.kind, alert.operator, alert.value, alert.bars,
        alert.frequency, alert.cooldown_seconds, list(alert.channels or []), alert.message, alert.expires_at,
        script_inputs=alert.script_inputs, condition_id=alert.condition_id,
    )
    if alert.kind == "drawing" and alert.drawing_id:
        drawing = session.get(Drawing, alert.drawing_id)
        if drawing is not None:
            snap.drawing_kind, snap.drawing_points = drawing.kind, list(drawing.points or [])
    if alert.kind == "script" and alert.script_id is not None:
        script = session.get(Script, alert.script_id)
        if script is not None:
            snap.script_source = script.source
    return snap


class AlertEngine:
    def __init__(self, streams: BarStreams, service: MarketService) -> None:
        self.streams = streams
        self.service = service
        self.alerts: dict[int, Snapshot] = {}
        self.states: dict[int, State] = {}
        self._unsubs: dict[tuple[str, str], Callable[[], None]] = {}
        self._task: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()

    async def start(self) -> None:
        await self.sync()
        self._task = asyncio.create_task(self._housekeeping(), name="alerts:housekeeping")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(BaseException):
                await self._task
        for unsub in self._unsubs.values():
            unsub()
        self._unsubs.clear()

    async def _housekeeping(self) -> None:
        while True:
            await asyncio.sleep(RESYNC_SECONDS)
            try:
                await self.sync()
            except Exception:
                logger.exception("alert resync failed")

    def _load(self) -> dict[int, Snapshot]:
        now = utcnow()
        snaps: dict[int, Snapshot] = {}
        with session_scope() as s:
            for alert in s.scalars(select(Alert).where(Alert.active.is_(True))).all():
                expires = alert.expires_at
                if expires is not None and (expires if expires.tzinfo else expires.replace(tzinfo=UTC)) <= now:
                    alert.active, alert.status = False, "expired"
                    continue
                snaps[alert.id] = _snapshot(alert, s)
        return snaps

    async def sync(self) -> None:
        """Reconcile in-memory alerts and stream subscriptions with the database."""
        async with self._lock:
            snaps = await asyncio.to_thread(self._load)
            for alert_id in set(self.alerts) - set(snaps):
                self.states.pop(alert_id, None)
            self.alerts = snaps
            for snap in snaps.values():
                if snap.id not in self.states:
                    self.states[snap.id] = State()
                    if snap.kind == "change":
                        await self._preload(snap)
            wanted = {(a.symbol, a.timeframe) for a in snaps.values()}
            for key in set(self._unsubs) - wanted:
                self._unsubs.pop(key)()
            for key in wanted - set(self._unsubs):
                self._unsubs[key] = self.streams.subscribe(key[0], key[1], self.on_bar)

    async def _preload(self, snap: Snapshot) -> None:
        try:
            bars = await self.service.bars(snap.symbol, snap.timeframe, limit=(snap.bars or 1) + 5)
        except Exception as exc:
            logger.warning("preloading %s for alert %s failed: %s", snap.symbol, snap.id, exc)
            return
        self.states[snap.id].closes.update({b.time: b.close for b in bars})

    # ---- evaluation ----------------------------------------------------------------------

    async def on_bar(self, symbol: str, tf: str, bar: Bar) -> None:
        for snap in [a for a in self.alerts.values() if a.symbol == symbol and a.timeframe == tf]:
            try:
                await self.evaluate(snap, bar)
            except Exception:
                logger.exception("evaluating alert %s failed", snap.id)

    async def evaluate(self, snap: Snapshot, bar: Bar) -> None:
        st = self.states.setdefault(snap.id, State())
        closed: Bar | None = st.last_bar if st.bar_time is not None and bar.time > st.bar_time else None
        st.bar_time = max(bar.time, st.bar_time or 0)
        if bar.time >= (st.last_bar.time if st.last_bar else 0):
            st.last_bar = bar

        if snap.frequency == "once_per_bar_close":
            if closed is None:
                return
            subject = closed
        else:
            subject = bar

        if snap.kind == "script":
            await self._evaluate_script(snap, st, subject, closed is not None)
            return

        price = subject.close
        hit = False
        if snap.kind == "price":
            hit = check_level(snap.operator, st.prev_price, snap.value, price, snap.value)
            st.prev_price = price
        elif snap.kind == "drawing":
            level = drawing_level(snap.drawing_kind or "", snap.drawing_points or [], subject.time)
            hit = check_level(snap.operator, st.prev_price, st.prev_level, price, level)
            st.prev_price, st.prev_level = price, level
        elif snap.kind == "change":
            st.closes[subject.time] = price
            if len(st.closes) > (snap.bars or 1) + 50:
                for t in sorted(st.closes)[: len(st.closes) - (snap.bars or 1) - 50]:
                    del st.closes[t]
            closes = [st.closes[t] for t in sorted(st.closes)]
            hit = check_change(snap.operator, closes, snap.bars or 1, snap.value or 0)
        if hit:
            await self.fire(snap, st, subject, price)

    async def _evaluate_script(self, snap: Snapshot, st: State, subject: Bar, bar_closed: bool) -> None:
        if snap.script_source is None or st.script_busy:
            return
        now = time.monotonic()
        if not bar_closed and now - st.script_ran_at < SCRIPT_THROTTLE_SECONDS:
            return
        st.script_ran_at, st.script_busy = now, True
        try:
            result = await execute(snap.script_source, snap.symbol, snap.timeframe, snap.script_inputs or {},
                                   SCRIPT_BARS)
        except Exception as exc:
            await self._set_error(snap.id, f"script failed: {exc}")
            return
        finally:
            st.script_busy = False
        times: list[int] = result["times"]
        try:
            idx = times.index(subject.time)
        except ValueError:
            return
        if snap.condition_id == "alert()":
            calls = [c for c in result["alerts"] if c["index"] == idx]
            if calls:
                await self.fire(snap, st, subject, subject.close, script_message=calls[-1]["message"])
            return
        cond = next((c for c in result["alertconditions"] if c["id"] == snap.condition_id), None)
        if cond is None:
            await self._set_error(snap.id, f"alert condition {snap.condition_id} not found in script")
            return
        if cond["values"][idx]:
            await self.fire(snap, st, subject, subject.close, script_message=cond["message"])

    async def fire(self, snap: Snapshot, st: State, bar: Bar, price: float, script_message: str | None = None) -> None:
        now = time.monotonic()
        if snap.frequency in ("once_per_bar", "once_per_bar_close") and st.last_fire_bar == bar.time:
            return
        if snap.frequency == "every_time" and now - st.last_fire_at < max(snap.cooldown, 1):
            return
        if snap.frequency == "once" and st.last_fire_at:
            return
        st.last_fire_bar, st.last_fire_at = bar.time, now

        ticker = snap.symbol.split(":", 1)[-1]
        values = {
            "symbol": snap.symbol, "ticker": ticker, "exchange": snap.symbol.split(":", 1)[0],
            "price": f"{price:g}", "close": f"{price:g}", "open": f"{bar.open:g}", "high": f"{bar.high:g}",
            "low": f"{bar.low:g}", "volume": f"{bar.volume:g}", "timeframe": snap.timeframe, "name": snap.name,
            "time": datetime.fromtimestamp(bar.time / 1000, UTC).strftime("%Y-%m-%d %H:%M UTC"),
            "condition": describe(snap.kind, snap.operator, snap.value, snap.bars),
        }
        template = snap.message or script_message or "{{ticker}} {{condition}} — price {{price}} ({{timeframe}})"
        message = render(template, values)
        if script_message and snap.message:
            message = f"{message}\n{render(script_message, values)}"
        prefs = await asyncio.to_thread(load_preferences)
        note = Notification(snap.name, message, snap.symbol, price, snap.id)
        deliveries = await dispatch(note, ["inapp", *snap.channels], prefs)
        await asyncio.to_thread(self._record, snap, price, message, deliveries)
        await bus.publish({"type": "alerts_changed"})
        if snap.frequency == "once":
            await self.sync()

    def _record(self, snap: Snapshot, price: float, message: str, deliveries: dict[str, str]) -> None:
        with session_scope() as s:
            s.add(AlertEvent(alert_id=snap.id, alert_name=snap.name, symbol=snap.symbol, price=price,
                             message=message, deliveries=deliveries))
            alert = s.get(Alert, snap.id)
            if alert is not None:
                alert.trigger_count += 1
                alert.last_triggered_at = utcnow()
                failed = {k: v for k, v in deliveries.items() if v != "ok"}
                alert.last_error = "; ".join(f"{k}: {v}" for k, v in failed.items()) or None
                if snap.frequency == "once":
                    alert.active, alert.status = False, "triggered"

    async def _set_error(self, alert_id: int, error: str) -> None:
        def write() -> None:
            with session_scope() as s:
                alert = s.get(Alert, alert_id)
                if alert is not None and alert.last_error != error:
                    alert.last_error = error

        logger.warning("alert %s: %s", alert_id, error)
        await asyncio.to_thread(write)


engine = AlertEngine(bar_streams, market)
