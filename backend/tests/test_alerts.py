import httpx
import pytest
import respx

from app.features.alerts.conditions import check_change, check_level, drawing_level, render
from app.features.alerts.engine import AlertEngine, Snapshot, State
from app.features.alerts.notifiers.base import Notification
from app.features.alerts.notifiers.channels import dispatch
from app.features.market.providers.base import Bar
from app.features.settings.schemas import Preferences


@pytest.mark.parametrize(
    ("op", "prev", "cur", "expected"),
    [
        ("crossing_up", 99, 101, True),
        ("crossing_up", 101, 99, False),
        ("crossing_down", 101, 99, True),
        ("crossing", 101, 99, True),
        ("crossing", 99, 99.5, False),
        ("crossing_up", 99, 100, True),  # touching the level counts
        ("greater_than", None, 101, True),
        ("less_than", None, 101, False),
    ],
)
def test_check_level(op: str, prev: float | None, cur: float, expected: bool) -> None:
    assert check_level(op, prev, 100, cur, 100) is expected


def test_first_tick_never_counts_as_cross() -> None:
    assert not check_level("crossing", None, None, 101, 100)


def test_drawing_level_interpolates_trend_lines() -> None:
    pts = [{"timestamp": 0, "value": 100}, {"timestamp": 100, "value": 200}]
    assert drawing_level("segment", pts, 50) == 150
    assert drawing_level("segment", pts, 150) is None
    assert drawing_level("line", pts, 50) == 150
    assert drawing_level("line", pts, 150) is None
    assert drawing_level("rayLine", pts, 150) == 250
    assert drawing_level("rayLine", pts, -10) is None
    assert drawing_level("straightLine", pts, -100) == 0
    assert drawing_level("horizontalStraightLine", [{"timestamp": 5, "value": 42}], 999) == 42
    assert drawing_level("horizontalRayLine", [{"timestamp": 5, "value": 42}], 1) is None


def test_check_change() -> None:
    closes = [100, 101, 103, 106]
    assert check_change("up", closes, 3, 5)
    assert not check_change("up", closes, 3, 7)
    assert not check_change("down", closes, 3, 5)
    assert check_change("either", [100, 90], 1, 5)


def test_render_placeholders() -> None:
    assert render("{{ticker}} at {{ price }} {{unknown}}", {"ticker": "BTC", "price": 5}) == "BTC at 5 {{unknown}}"


def snap(**kw) -> Snapshot:  # type: ignore[no-untyped-def]
    base = {"id": 1, "name": "a", "symbol": "FAKE:TEST", "timeframe": "1h", "kind": "price", "operator": "crossing_up",
                "value": 100.0, "bars": None, "frequency": "once_per_bar", "cooldown": 0, "channels": [], "message": "",
                "expires_at": None}
    base.update(kw)
    return Snapshot(**base)


class Recorder(AlertEngine):
    def __init__(self) -> None:
        super().__init__(None, None)  # type: ignore[arg-type]
        self.fired: list[float] = []

    async def fire(self, snap, st, bar, price, script_message=None):  # type: ignore[no-untyped-def]
        if snap.frequency == "once_per_bar" and st.last_fire_bar == bar.time:
            return
        st.last_fire_bar = bar.time
        self.fired.append(price)


def bar(t: int, close: float) -> Bar:
    return Bar(t, close, close, close, close, 1)


async def test_engine_crossing_fires_once_per_bar() -> None:
    eng = Recorder()
    s = snap()
    eng.states[1] = State()
    for t, price in [(0, 99), (0, 101), (0, 99), (0, 102), (1, 98), (1, 103)]:
        await eng.evaluate(s, bar(t, price))
    assert eng.fired == [101, 103]


async def test_engine_bar_close_uses_closed_bar() -> None:
    eng = Recorder()
    s = snap(frequency="once_per_bar_close")
    eng.states[1] = State()
    # bar 0 closes at 99, bar 1 closes at 101 -> fires when bar 2 opens
    for t, price in [(0, 98), (0, 99), (1, 105), (1, 101), (2, 101)]:
        await eng.evaluate(s, bar(t, price))
    assert eng.fired == [101]


@respx.mock
async def test_telegram_payload() -> None:
    route = respx.post("https://api.telegram.org/botTOKEN/sendMessage").mock(
        return_value=httpx.Response(200, json={"ok": True})
    )
    prefs = Preferences(telegram_enabled=True, telegram_bot_token="TOKEN", telegram_chat_id="42")
    result = await dispatch(Notification("BTC alert", "crossed 100"), ["telegram"], prefs)
    assert result == {"telegram": "ok"}
    body = route.calls[0].request.read().decode()
    assert '"chat_id":"42"' in body.replace(" ", "") and "crossed 100" in body


async def test_unconfigured_channel_reports_error() -> None:
    result = await dispatch(Notification("x", "y"), ["telegram", "discord"], Preferences())
    assert "not configured" in result["telegram"] and "not configured" in result["discord"]
