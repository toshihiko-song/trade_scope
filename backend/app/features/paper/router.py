"""Paper trading API. Mutations run under the engine lock so they never race a fill."""

import asyncio
from collections.abc import Callable
from typing import Literal

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import session_scope
from app.core.events import bus
from app.features.market.service import market
from app.features.paper import service
from app.features.paper.engine import engine
from app.features.paper.models import PaperOrder, PaperPosition, PaperTrade
from app.features.paper.schemas import (
    AccountOut,
    AccountReset,
    AccountUpdate,
    OrderCreate,
    OrderOut,
    PositionClose,
    PositionOut,
    PositionUpdate,
    StatsOut,
    TradeOut,
    TradeUpdate,
)
from app.features.paper.service import PaperError
from app.features.paper.stats import compute_stats

router = APIRouter(prefix="/paper", tags=["paper trading"])


async def _db[T](fn: Callable[[Session], T]) -> T:
    """Run `fn` in a committed session on a worker thread, mapping rule violations to 400."""

    def run() -> T:
        with session_scope() as s:
            return fn(s)

    try:
        return await asyncio.to_thread(run)
    except PaperError as exc:
        raise HTTPException(400, str(exc)) from None


async def _mark(symbol: str) -> float:
    try:
        market.provider(symbol)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    price = await engine.mark_price(symbol)
    if price is None:
        raise HTTPException(503, f"no live price for {symbol} right now; try again in a moment")
    return price


def _position(s: Session, position_id: int) -> PaperPosition:
    position = s.get(PaperPosition, position_id)
    if position is None:
        raise HTTPException(404, f"position {position_id} not found (it may have been closed)")
    return position


def _position_out(p: PaperPosition, cross_liq: dict[int, float | None] | None = None) -> PositionOut:
    mark, pnl = engine.unrealized(p)
    update: dict[str, float | None] = {"mark_price": mark, "unrealized_pnl": pnl}
    if p.margin_mode == "cross":
        update["liquidation_price"] = (cross_liq or {}).get(p.id)
    return PositionOut.model_validate(p).model_copy(update=update)


# ---- account ------------------------------------------------------------------------------


def _account_out(s: Session) -> AccountOut:
    account = service.get_account(s)
    used = service.used_margin(s)
    reserved = service.reserved_margin(s, account.fee_rate)
    realized = s.scalar(select(func.coalesce(func.sum(PaperTrade.net_pnl), 0.0))) or 0.0
    return AccountOut(
        initial_balance=account.initial_balance, balance=account.balance, fee_rate=account.fee_rate,
        used_margin=used, reserved_margin=reserved, available=service.available(s, account, marks=engine.fresh_marks()),
        realized_pnl=realized,
        open_positions=s.scalar(select(func.count()).select_from(PaperPosition)) or 0,
        pending_orders=s.scalar(select(func.count()).select_from(PaperOrder).where(PaperOrder.status == "pending"))
        or 0,
        reset_at=account.reset_at,
    )


@router.get("/account", response_model=AccountOut, response_model_by_alias=True)
async def get_account() -> AccountOut:
    return await _db(_account_out)


@router.post("/account/reset", response_model=AccountOut, response_model_by_alias=True)
async def reset_account(body: AccountReset) -> AccountOut:
    def run(s: Session) -> AccountOut:
        service.reset_account(s, body.initial_balance, body.fee_rate)
        s.flush()
        return _account_out(s)

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


@router.patch("/account", response_model=AccountOut, response_model_by_alias=True)
async def update_account(body: AccountUpdate) -> AccountOut:
    def run(s: Session) -> AccountOut:
        service.get_account(s).fee_rate = body.fee_rate
        return _account_out(s)

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


# ---- orders -------------------------------------------------------------------------------


@router.get("/orders", response_model=list[OrderOut], response_model_by_alias=True)
async def list_orders(status: Literal["pending", "all"] = "pending", limit: int = 200) -> list[OrderOut]:
    def run(s: Session) -> list[OrderOut]:
        q = select(PaperOrder).order_by(PaperOrder.created_at.desc(), PaperOrder.id.desc()).limit(min(limit, 1000))
        if status == "pending":
            q = q.where(PaperOrder.status == "pending")
        return [OrderOut.model_validate(o) for o in s.scalars(q)]

    return await _db(run)


@router.post("/orders", status_code=201, response_model=OrderOut, response_model_by_alias=True)
async def place_order(body: OrderCreate) -> OrderOut:
    mark = await _mark(body.symbol)

    def run(s: Session) -> OrderOut:
        order = service.place_order(
            s, symbol=body.symbol, side=body.side, order_type=body.order_type, quantity=body.quantity,
            leverage=body.leverage, mark=mark, price=body.price, stop_loss=body.stop_loss,
            take_profit=body.take_profit, margin_mode=body.margin_mode, note=body.note, marks=engine.fresh_marks(),
        )
        return OrderOut.model_validate(order)

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


@router.delete("/orders/{order_id}", status_code=204)
async def cancel_order(order_id: int) -> None:
    def run(s: Session) -> None:
        order = s.get(PaperOrder, order_id)
        if order is None:
            raise HTTPException(404, f"order {order_id} not found")
        service.cancel_order(s, order)

    async with engine.lock:
        await _db(run)
    await engine.after_change()


# ---- positions ----------------------------------------------------------------------------


@router.get("/positions", response_model=list[PositionOut], response_model_by_alias=True)
async def list_positions() -> list[PositionOut]:
    def run(s: Session) -> list[PositionOut]:
        cross_liq = service.cross_liquidation_prices(s, engine.fresh_marks())
        rows = s.scalars(select(PaperPosition).order_by(PaperPosition.opened_at.desc()))
        return [_position_out(p, cross_liq) for p in rows]

    return await _db(run)


@router.patch("/positions/{position_id}", response_model=PositionOut, response_model_by_alias=True)
async def update_position(position_id: int, body: PositionUpdate) -> PositionOut:
    changes = body.model_dump(exclude_unset=True)
    symbol = await _db(lambda s: _position(s, position_id).symbol)
    mark = await engine.mark_price(symbol)

    def run(s: Session) -> PositionOut:
        position = _position(s, position_id)
        if "note" in changes:
            position.note = changes.pop("note") or ""
        if changes:
            service.set_brackets(position, mark, changes)
        return _position_out(position, service.cross_liquidation_prices(s, engine.fresh_marks()))

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


@router.post("/positions/{position_id}/close", response_model=TradeOut, response_model_by_alias=True)
async def close_position(position_id: int, body: PositionClose | None = None) -> TradeOut:
    symbol = await _db(lambda s: _position(s, position_id).symbol)
    mark = await _mark(symbol)

    def run(s: Session) -> TradeOut:
        trade = service.close_position(s, _position(s, position_id), mark, body.quantity if body else None)
        return TradeOut.model_validate(trade)

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


@router.post("/positions/close-all", response_model=list[TradeOut], response_model_by_alias=True)
async def close_all(symbol: str | None = None) -> list[TradeOut]:
    def symbols(s: Session) -> set[str]:
        q = select(PaperPosition.symbol)
        return set(s.scalars(q.where(PaperPosition.symbol == symbol) if symbol else q))

    marks = {sym: await _mark(sym) for sym in await _db(symbols)}

    def run(s: Session) -> list[TradeOut]:
        out = []
        for p in s.scalars(select(PaperPosition).order_by(PaperPosition.id)).all():
            if p.symbol in marks:
                out.append(TradeOut.model_validate(service.close_position(s, p, marks[p.symbol])))
        return out

    async with engine.lock:
        out = await _db(run)
    await engine.after_change()
    return out


# ---- history & stats ----------------------------------------------------------------------


@router.get("/trades", response_model=list[TradeOut], response_model_by_alias=True)
async def list_trades(symbol: str | None = None, limit: int = 1000) -> list[TradeOut]:
    def run(s: Session) -> list[TradeOut]:
        q = select(PaperTrade).order_by(PaperTrade.closed_at.desc(), PaperTrade.id.desc()).limit(min(limit, 10_000))
        if symbol:
            q = q.where(PaperTrade.symbol == symbol)
        return [TradeOut.model_validate(t) for t in s.scalars(q)]

    return await _db(run)


@router.patch("/trades/{trade_id}", response_model=TradeOut, response_model_by_alias=True)
async def update_trade(trade_id: int, body: TradeUpdate) -> TradeOut:
    """Journal note on a closed trade."""

    def run(s: Session) -> TradeOut:
        trade = s.get(PaperTrade, trade_id)
        if trade is None:
            raise HTTPException(404, f"trade {trade_id} not found")
        trade.note = body.note
        return TradeOut.model_validate(trade)

    out = await _db(run)
    await bus.publish({"type": "paper_changed"})
    return out


@router.get("/stats", response_model=StatsOut, response_model_by_alias=True)
async def stats() -> StatsOut:
    def run(s: Session) -> StatsOut:
        account = service.get_account(s)
        trades = s.scalars(select(PaperTrade)).all()
        return StatsOut.model_validate(compute_stats(trades, account.initial_balance, account.reset_at))

    return await _db(run)
