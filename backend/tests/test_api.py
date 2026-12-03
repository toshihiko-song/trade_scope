import pytest
from fastapi.testclient import TestClient

from app.features.market.providers.base import Bar, resample

API = "/api/v1"


def test_bars_and_cache(client: TestClient) -> None:
    r = client.get(f"{API}/market/bars", params={"symbol": "FAKE:TEST", "tf": "1h", "limit": 50})
    assert r.status_code == 200
    bars = r.json()
    assert len(bars) == 50 and bars[0]["time"] < bars[-1]["time"]
    older = client.get(f"{API}/market/bars", params={"symbol": "FAKE:TEST", "tf": "1h", "limit": 20,
                                                     "end": bars[0]["time"]}).json()
    assert len(older) == 20 and older[-1]["time"] < bars[0]["time"]


def test_bad_symbol_and_timeframe(client: TestClient) -> None:
    assert client.get(f"{API}/market/bars", params={"symbol": "nope", "tf": "1h"}).status_code == 400
    assert client.get(f"{API}/market/bars", params={"symbol": "FAKE:TEST", "tf": "5m"}).status_code == 400


def test_watchlists_crud(client: TestClient) -> None:
    lists = client.get(f"{API}/watchlists").json()
    assert [w["name"] for w in lists] == ["Crypto", "US", "PSE"]  # seeded
    wl = client.post(f"{API}/watchlists", json={"name": "Mine", "symbols": ["FAKE:A", "FAKE:A", "FAKE:B"]}).json()
    assert [i["symbol"] for i in wl["items"]] == ["FAKE:A", "FAKE:B"]
    wl = client.post(f"{API}/watchlists/{wl['id']}/items", json={"symbol": "FAKE:C"}).json()
    ids = [i["id"] for i in wl["items"]]
    wl = client.put(f"{API}/watchlists/{wl['id']}/items/order", json={"ids": list(reversed(ids))}).json()
    assert [i["symbol"] for i in wl["items"]] == ["FAKE:C", "FAKE:B", "FAKE:A"]
    wl = client.delete(f"{API}/watchlists/{wl['id']}/items/{ids[0]}").json()
    assert len(wl["items"]) == 2
    assert client.patch(f"{API}/watchlists/{wl['id']}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"{API}/watchlists/{wl['id']}").status_code == 204
    assert client.delete(f"{API}/watchlists/99999").status_code == 404


def test_drawings_crud(client: TestClient) -> None:
    body = {"symbol": "FAKE:TEST", "kind": "segment",
            "points": [{"timestamp": 1, "value": 2.5}, {"timestamp": 3, "value": 4}], "styles": {"line": {"color": "#fff"}}}
    assert client.put(f"{API}/drawings/d1", json=body).status_code == 200
    body["locked"] = True
    client.put(f"{API}/drawings/d1", json=body)
    client.put(f"{API}/drawings/d2", json={**body, "kind": "priceLine"})
    got = client.get(f"{API}/drawings", params={"symbol": "FAKE:TEST"}).json()
    assert [d["id"] for d in got] == ["d1", "d2"] and got[0]["locked"] is True
    client.delete(f"{API}/drawings/d1")
    assert client.delete(f"{API}/drawings", params={"symbol": "FAKE:TEST"}).json() == {"deleted": 1}


def test_scripts_run_and_errors(client: TestClient) -> None:
    scripts = client.get(f"{API}/scripts").json()
    rsi = next(s for s in scripts if s["name"] == "RSI")
    r = client.post(f"{API}/scripts/{rsi['id']}/run", json={"symbol": "FAKE:TEST", "timeframe": "1h", "limit": 200})
    assert r.status_code == 200
    out = r.json()
    assert len(out["times"]) == len(out["plots"][0]["values"]) == 200
    bad = client.post(f"{API}/scripts/run", json={"source": "plot(", "symbol": "FAKE:TEST", "timeframe": "1h"})
    assert bad.status_code == 422 and bad.json()["error"]["line"] == 1
    assert client.post(f"{API}/scripts/check", json={"name": "x", "source": "plot(close)"}).json()["ok"]


def test_alerts_crud_and_validation(client: TestClient) -> None:
    bad = client.post(f"{API}/alerts", json={"name": "x", "symbol": "FAKE:TEST", "kind": "price"})
    assert bad.status_code == 422
    created = client.post(f"{API}/alerts", json={
        "name": "Above 100", "symbol": "FAKE:TEST", "timeframe": "1h", "kind": "price",
        "operator": "crossing_up", "value": 100, "channels": ["inapp", "telegram"]}).json()
    assert created["status"] == "active" and created["channels"] == ["inapp", "telegram"]
    paused = client.patch(f"{API}/alerts/{created['id']}", json={"active": False}).json()
    assert paused["status"] == "paused"
    assert client.get(f"{API}/alerts/events").status_code == 200
    assert client.delete(f"{API}/alerts/{created['id']}").status_code == 204


def test_preferences(client: TestClient) -> None:
    prefs = client.get(f"{API}/settings/preferences").json()
    assert prefs["cryptoExchanges"] == ["mexc"]
    updated = client.patch(f"{API}/settings/preferences", json={"telegramChatId": "123"}).json()
    assert updated["telegramChatId"] == "123" and updated["cryptoExchanges"] == ["mexc"]
    system = client.get(f"{API}/settings/system").json()
    assert system["tradingMode"] == "paper" and "mexc" in system["supportedExchanges"]


def test_resample_aligns_buckets() -> None:
    hour = 3_600_000
    bars = [Bar(i * hour, 10 + i, 11 + i, 9 + i, 10.5 + i, 1) for i in range(8)]
    out = resample(bars, "4h")
    assert [b.time for b in out] == [0, 4 * hour]
    assert out[0].open == 10 and out[0].close == 13.5 and out[0].high == 14 and out[0].low == 9 and out[0].volume == 4


def test_script_run_covers_the_charts_loaded_history(client: TestClient, fake_provider) -> None:  # type: ignore[no-untyped-def]
    body = {"source": 'indicator("t")\nplot(ta.sma(close, 5))', "symbol": "FAKE:TEST", "timeframe": "1h", "limit": 50}
    latest = client.post(f"{API}/scripts/run", json=body).json()
    assert len(latest["times"]) == 50

    start = fake_provider.data[200].time
    full = client.post(f"{API}/scripts/run", json={**body, "start": start}).json()
    # Reaches back past `start` (with warm-up) and still ends at the newest bar.
    assert full["times"][0] < start
    assert full["times"][-1] == fake_provider.data[-1].time
    values = full["plots"][0]["values"]
    assert values[full["times"].index(start)] is not None  # already warmed up at the chart's left edge


CROSS_STRATEGY = """strategy("x", initial_capital=1000, default_qty_type=strategy.percent_of_equity, default_qty_value=100)
fast = ta.sma(close, 5)
slow = ta.sma(close, 20)
if ta.crossover(fast, slow)
    strategy.entry("L", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("L")
"""


def test_backtest_reports_trades_equity_and_stats(client: TestClient, fake_provider) -> None:  # type: ignore[no-untyped-def]
    start = fake_provider.data[100].time
    body = {"source": CROSS_STRATEGY, "symbol": "FAKE:TEST", "timeframe": "1h", "start": start,
            "overrides": {"commissionValue": 0.1}}
    r = client.post(f"{API}/backtest", json=body)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["settings"]["initialCapital"] == 1000 and res["settings"]["commissionValue"] == 0.1
    trades = res["trades"]
    assert trades and all(t["entryTime"] >= start for t in trades)
    summary = res["summary"]
    closed = [t for t in trades if not t["open"]]
    assert summary["all"]["totalTrades"] == len(closed)
    assert summary["all"]["netProfit"] == pytest.approx(sum(t["pnl"] for t in closed))
    assert res["equity"][0]["time"] >= start and res["equity"][-1]["time"] == fake_provider.data[-1].time
    # The chart run of the same strategy carries trades for markers but not the equity curve.
    chart = client.post(f"{API}/scripts/run", json={"source": CROSS_STRATEGY, "symbol": "FAKE:TEST",
                                                    "timeframe": "1h", "limit": 200}).json()
    assert chart["strategy"]["trades"] and "equity" not in chart["strategy"]


def test_backtest_rejects_indicators(client: TestClient) -> None:
    r = client.post(f"{API}/backtest", json={"source": 'indicator("t")\nplot(close)', "symbol": "FAKE:TEST"})
    assert r.status_code == 400 and "strategy" in r.json()["detail"]
