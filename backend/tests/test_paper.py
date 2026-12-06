import pytest
from fastapi.testclient import TestClient

from app.core.db import session_scope
from app.features.paper import service
from app.features.paper.models import PaperPosition
from app.features.paper.service import PaperError

API = "/api/v1/paper"
SYM = "FAKE:TEST"


@pytest.fixture(autouse=True)
def fresh_account(client: TestClient) -> None:
    client.post(f"{API}/account/reset", json={"initialBalance": 10_000, "feeRate": 0.001})


def _open(s, side="buy", qty=1.0, lev=10, mark=100.0, **kw):  # type: ignore[no-untyped-def]
    order = service.place_order(s, symbol=SYM, side=side, order_type=kw.pop("order_type", "market"),
                                quantity=qty, leverage=lev, mark=mark, **kw)
    return order, (s.get(PaperPosition, order.position_id) if order.position_id else None)


def test_market_long_margin_fees_and_close() -> None:
    with session_scope() as s:
        order, pos = _open(s, qty=10, lev=10, mark=100)
        assert order.status == "filled" and pos is not None
        assert pos.margin == pytest.approx(100)  # 1000 notional / 10x
        assert pos.liquidation_price == pytest.approx(100 * (1 - 0.1 + 0.005))
        account = service.get_account(s)
        assert account.balance == pytest.approx(10_000 - 1)  # 0.1% entry fee on 1000
        assert service.available(s, account) == pytest.approx(10_000 - 1 - 100)

        trade = service.close_position(s, pos, 110)
        assert trade.gross_pnl == pytest.approx(100)
        assert trade.fees == pytest.approx(1 + 1.1)
        assert trade.net_pnl == pytest.approx(100 - 2.1)
        assert service.get_account(s).balance == pytest.approx(10_000 + 100 - 2.1)
        assert s.get(PaperPosition, pos.id) is None


def test_short_partial_close_keeps_the_rest() -> None:
    with session_scope() as s:
        _, pos = _open(s, side="sell", qty=4, lev=5, mark=50)
        assert pos.side == "short"
        trade = service.close_position(s, pos, 40, quantity=1)
        assert trade.gross_pnl == pytest.approx(10)
        assert pos.quantity == pytest.approx(3) and pos.margin == pytest.approx(30)
        with pytest.raises(PaperError):
            service.close_position(s, pos, 40, quantity=5)


def test_not_enough_funds_and_bad_brackets() -> None:
    with session_scope() as s:
        with pytest.raises(PaperError, match="not enough"):
            _open(s, qty=1000, lev=1, mark=100)  # 100k notional at 1x
        with pytest.raises(PaperError, match="stop loss"):
            _open(s, qty=1, mark=100, stop_loss=105)
        with pytest.raises(PaperError, match="take profit"):
            _open(s, side="sell", qty=1, mark=100, take_profit=105)


def test_triggers_stop_target_liquidation_and_pending_orders() -> None:
    with session_scope() as s:
        _, sl_pos = _open(s, qty=1, lev=2, mark=100, stop_loss=95, take_profit=120)
        _, liq_pos = _open(s, qty=1, lev=50, mark=100)  # liquidates near 98.5
        limit, _ = _open(s, qty=1, lev=1, mark=100, order_type="limit", price=90)
        assert limit.status == "pending"
        assert service.process_price(s, SYM, 99) == []

        fills = service.process_price(s, SYM, 98)
        assert [f.kind for f in fills] == ["liquidation"]
        assert s.get(PaperPosition, liq_pos.id) is None

        fills = service.process_price(s, SYM, 89)
        assert sorted(f.kind for f in fills) == ["order_filled", "stop_loss"]
        assert limit.status == "filled" and limit.fill_price == 89  # gapped through: better price
        assert s.get(PaperPosition, sl_pos.id) is None

        levels = service.trigger_levels(s)
        assert SYM in levels


def test_liquidation_loses_exactly_the_margin() -> None:
    with session_scope() as s:
        _, pos = _open(s, qty=1, lev=10, mark=100)
        margin, fee = pos.margin, pos.entry_fee
        before = service.get_account(s).balance
        trade = service.process_price(s, SYM, 50)[0]
        assert trade.kind == "liquidation"
        assert service.get_account(s).balance == pytest.approx(before - margin)
        assert trade.pnl == pytest.approx(-margin - fee)


def test_api_flow(client: TestClient) -> None:
    last = client.get("/api/v1/market/quotes", params={"symbols": SYM}).json()[SYM]["last"]

    r = client.post(f"{API}/orders", json={"symbol": SYM, "side": "buy", "quantity": 2, "leverage": 20,
                                           "stopLoss": last * 0.9, "takeProfit": last * 1.2})
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "filled" and r.json()["fillPrice"] == pytest.approx(last)

    bad = client.post(f"{API}/orders", json={"symbol": SYM, "side": "buy", "quantity": 1, "stopLoss": last * 2})
    assert bad.status_code == 400 and "stop loss" in bad.json()["detail"]
    assert client.post(f"{API}/orders", json={"symbol": SYM, "side": "buy", "quantity": 1,
                                              "leverage": 501}).status_code == 422

    pending = client.post(f"{API}/orders", json={"symbol": SYM, "side": "buy", "orderType": "limit",
                                                 "price": last * 0.5, "quantity": 1, "leverage": 5}).json()
    assert pending["status"] == "pending"
    account = client.get(f"{API}/account").json()
    assert account["openPositions"] == 1 and account["pendingOrders"] == 1
    assert account["reservedMargin"] > 0
    assert client.delete(f"{API}/orders/{pending['id']}").status_code == 204
    assert client.delete(f"{API}/orders/{pending['id']}").status_code == 400

    [pos] = client.get(f"{API}/positions").json()
    assert pos["leverage"] == 20 and pos["side"] == "long"
    moved = client.patch(f"{API}/positions/{pos['id']}", json={"stopLoss": None, "note": "breakout"}).json()
    assert moved["stopLoss"] is None and moved["takeProfit"] == pytest.approx(last * 1.2)

    half = client.post(f"{API}/positions/{pos['id']}/close", json={"quantity": 1}).json()
    assert half["quantity"] == 1 and half["note"] == "breakout"
    closed = client.post(f"{API}/positions/close-all").json()
    assert len(closed) == 1
    assert client.get(f"{API}/positions").json() == []

    trades = client.get(f"{API}/trades").json()
    assert len(trades) == 2 and all(t["reason"] == "manual" for t in trades)
    noted = client.patch(f"{API}/trades/{trades[0]['id']}", json={"note": "chased the entry"}).json()
    assert noted["note"] == "chased the entry"
    assert client.patch(f"{API}/trades/99999", json={"note": "x"}).status_code == 404
    stats = client.get(f"{API}/stats").json()
    assert stats["trades"] == 2 and stats["losses"] == 2  # flat price: fees make both small losses
    assert stats["equity"][0]["equity"] == 10_000 and len(stats["equity"]) == 3
    assert stats["long"]["trades"] == 2 and stats["short"]["trades"] == 0
    assert stats["bySymbol"][0]["symbol"] == SYM
    assert stats["realizedEquity"] == pytest.approx(client.get(f"{API}/account").json()["balance"])


def test_high_leverage_keeps_room_before_liquidation() -> None:
    with session_scope() as s:
        _, pos = _open(s, qty=1, lev=500, mark=100)
        # MMR scales down with leverage (0.1% at 500x), so liquidation sits just below entry.
        assert pos.liquidation_price == pytest.approx(100 * (1 - 1 / 500 + 0.001))
        assert pos.liquidation_price < 100
        assert service.process_price(s, SYM, 99.95) == []
        assert [f.kind for f in service.process_price(s, SYM, 99.85)] == ["liquidation"]


def test_cross_losses_can_exceed_position_margin() -> None:
    with session_scope() as s:
        _, pos = _open(s, qty=10, lev=10, mark=100, margin_mode="cross")
        assert pos.margin_mode == "cross" and pos.margin == pytest.approx(100)
        trade = service.close_position(s, pos, 75)  # −25%: 2.5× the margin
        assert trade.gross_pnl == pytest.approx(-250)
        assert trade.margin_mode == "cross"


def test_cross_liquidation_takes_the_pool_but_spares_isolated() -> None:
    with session_scope() as s:
        _, iso = _open(s, qty=10, lev=10, mark=100)  # isolated margin 100
        _, cross = _open(s, qty=200, lev=20, mark=100, margin_mode="cross")
        account = service.get_account(s)
        pool = service.cross_pool(s, account)
        maintenance = 200 * 100 * 0.005
        liq = service.cross_liquidation_prices(s, {SYM: 100})[cross.id]
        assert liq == pytest.approx(100 - (pool - maintenance) / 200)
        assert iso.id not in service.cross_liquidation_prices(s, {SYM: 100})
        # liquidate_cross only touches cross positions; the isolated one must survive with its margin.
        assert not service.cross_breached(s, {SYM: liq + 1})
        fills = service.liquidate_cross(s, {SYM: liq - 0.01})
        assert [f.kind for f in fills] == ["liquidation"]
        assert s.get(PaperPosition, cross.id) is None
        assert s.get(PaperPosition, iso.id) is not None  # isolated position untouched
        assert service.get_account(s).balance == pytest.approx(iso.margin)  # pool gone, margin kept


def test_cross_losses_reduce_available_funds() -> None:
    with session_scope() as s:
        _open(s, qty=10, lev=10, mark=100, margin_mode="cross")
        account = service.get_account(s)
        flat = service.available(s, account, marks={SYM: 100})
        assert service.available(s, account, marks={SYM: 90}) == pytest.approx(flat - 100)
        assert service.available(s, account, marks={SYM: 110}) == pytest.approx(flat)  # gains don't add


def test_migration_adds_margin_mode_to_old_tables() -> None:
    from sqlalchemy import create_engine, inspect, text

    from app.features.paper.models import migrate

    eng = create_engine("sqlite://")
    with eng.begin() as conn:
        for table in ("paper_positions", "paper_orders", "paper_trades"):
            conn.execute(text(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)"))
            conn.execute(text(f"INSERT INTO {table} (id) VALUES (1)"))
        migrate(conn)
        migrate(conn)  # idempotent
        assert "margin_mode" in {c["name"] for c in inspect(conn).get_columns("paper_trades")}
        assert conn.execute(text("SELECT margin_mode FROM paper_positions")).scalar() == "isolated"


def test_api_cross_order_reports_estimated_liquidation(client: TestClient) -> None:
    r = client.post(f"{API}/orders", json={"symbol": SYM, "side": "sell", "quantity": 5, "leverage": 50,
                                           "marginMode": "cross"})
    assert r.status_code == 201 and r.json()["marginMode"] == "cross"
    [pos] = client.get(f"{API}/positions").json()
    assert pos["marginMode"] == "cross"
    assert pos["liquidationPrice"] > pos["entryPrice"]  # a short liquidates above entry
