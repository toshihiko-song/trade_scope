"""Paper trading rules. Synchronous and database-only: callers supply the prices.

Every position is opened in one of two margin modes:

Isolated: the position's own margin is all it can lose.
  margin       = quantity × entry / leverage
  liquidation  = long: entry × (1 − 1/leverage + MMR), short: entry × (1 + 1/leverage − MMR)
  A liquidated isolated position loses exactly its margin.

Cross: the free balance backs every cross position together.
  cross pool   = wallet balance − isolated margins − funds reserved by pending orders
  maintenance  = Σ quantity × entry × MMR over cross positions
  All cross positions are liquidated together once  pool + Σ cross unrealized P&L ≤ maintenance.
  Liquidation takes the rest of the cross pool. Isolated margins are never touched and the
  balance never goes negative.

Fees are charged on notional on entry and again on exit (not on liquidation). The maintenance
margin rate (MMR) shrinks with leverage, as exchange tiers do: min(0.5%, 0.5 / leverage), so even
500× has room before liquidation.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.features.paper.models import PaperAccount, PaperOrder, PaperPosition, PaperTrade

ACCOUNT_ID = 1
DEFAULT_BALANCE = 10_000.0
DEFAULT_FEE_RATE = 0.0006  # 0.06% taker, typical for perpetual futures
BASE_MMR = 0.005
MAX_LEVERAGE = 500
EPS = 1e-12


class PaperError(ValueError):
    """A rejected request (not enough funds, a stop on the wrong side, …)."""


@dataclass(slots=True)
class Fill:
    """Something the engine did on its own, reported to the user."""

    kind: str  # order_filled | order_rejected | stop_loss | take_profit | liquidation
    symbol: str
    message: str
    pnl: float | None = None


def maintenance_rate(leverage: int) -> float:
    return min(BASE_MMR, 0.5 / leverage)


# ---- account ------------------------------------------------------------------------------


def get_account(s: Session) -> PaperAccount:
    account = s.get(PaperAccount, ACCOUNT_ID)
    if account is None:
        account = PaperAccount(id=ACCOUNT_ID, initial_balance=DEFAULT_BALANCE, balance=DEFAULT_BALANCE,
                               fee_rate=DEFAULT_FEE_RATE, reset_at=utcnow())
        s.add(account)
        s.flush()
    return account


def reset_account(s: Session, balance: float, fee_rate: float | None) -> PaperAccount:
    s.execute(delete(PaperPosition))
    s.execute(delete(PaperOrder))
    s.execute(delete(PaperTrade))
    account = get_account(s)
    account.initial_balance = account.balance = balance
    if fee_rate is not None:
        account.fee_rate = fee_rate
    account.reset_at = utcnow()
    return account


def positions(s: Session, mode: str | None = None) -> list[PaperPosition]:
    q = select(PaperPosition).order_by(PaperPosition.id)
    return list(s.scalars(q.where(PaperPosition.margin_mode == mode) if mode else q))


def used_margin(s: Session) -> float:
    return sum(p.margin for p in positions(s))


def order_reserve(order: PaperOrder, fee_rate: float) -> float:
    """Funds a pending order holds back: its margin plus the entry fee."""
    notional = order.quantity * (order.price or 0.0)
    return notional / order.leverage + notional * fee_rate


def reserved_margin(s: Session, fee_rate: float, exclude_order: int | None = None) -> float:
    pending = s.scalars(select(PaperOrder).where(PaperOrder.status == "pending"))
    return sum(order_reserve(o, fee_rate) for o in pending if o.id != exclude_order)


def unrealized(p: PaperPosition, mark: float) -> float:
    pnl = (mark - p.entry_price) * p.quantity * direction(p.side)
    return pnl if p.margin_mode == "cross" else max(pnl, -p.margin)


def cross_unrealized(s: Session, marks: Mapping[str, float]) -> float:
    """Σ unrealized P&L of cross positions; a position without a mark counts as flat."""
    return sum(unrealized(p, marks[p.symbol]) for p in positions(s, "cross") if p.symbol in marks)


def available(s: Session, account: PaperAccount, exclude_order: int | None = None,
              marks: Mapping[str, float] | None = None) -> float:
    """Free to open new positions: balance less margins and reserves, less cross losses."""
    free = account.balance - used_margin(s) - reserved_margin(s, account.fee_rate, exclude_order)
    return free + min(0.0, cross_unrealized(s, marks or {}))


def cross_pool(s: Session, account: PaperAccount) -> float:
    isolated = sum(p.margin for p in positions(s, "isolated"))
    return account.balance - isolated - reserved_margin(s, account.fee_rate)


def cross_maintenance(cross: list[PaperPosition]) -> float:
    return sum(p.quantity * p.entry_price * maintenance_rate(p.leverage) for p in cross)


def cross_liquidation_prices(s: Session, marks: Mapping[str, float]) -> dict[int, float | None]:
    """Estimated price at which each cross position would liquidate the cross account, holding
    every other position at its current mark. None: no such price (e.g. a long would need < 0)."""
    account = get_account(s)
    cross = positions(s, "cross")
    if not cross:
        return {}
    pool, mm = cross_pool(s, account), cross_maintenance(cross)
    pnl = {p.id: unrealized(p, marks.get(p.symbol, p.entry_price)) for p in cross}
    total = sum(pnl.values())
    out: dict[int, float | None] = {}
    for p in cross:
        room = pool + total - pnl[p.id] - mm  # what this position may lose before liquidation
        price = p.entry_price - room / p.quantity * direction(p.side)
        out[p.id] = price if price > 0 else None
    return out


# ---- pricing helpers ----------------------------------------------------------------------


def direction(side: str) -> int:
    return 1 if side in ("long", "buy") else -1


def position_side(order_side: str) -> str:
    return "long" if order_side == "buy" else "short"


def liquidation_price(side: str, entry: float, leverage: int) -> float:
    """Isolated-margin liquidation price."""
    mmr = maintenance_rate(leverage)
    if side == "long":
        return max(0.0, entry * (1 - 1 / leverage + mmr))
    return entry * (1 + 1 / leverage - mmr)


def check_brackets(side: str, reference: float, stop_loss: float | None, take_profit: float | None) -> None:
    """Stop loss must sit on the losing side of the reference price, take profit on the winning side."""
    long = side in ("long", "buy")
    if stop_loss is not None:
        if stop_loss <= 0:
            raise PaperError("stop loss must be above zero")
        if long and stop_loss >= reference:
            raise PaperError(f"a long's stop loss must be below {reference:g}")
        if not long and stop_loss <= reference:
            raise PaperError(f"a short's stop loss must be above {reference:g}")
    if take_profit is not None:
        if take_profit <= 0:
            raise PaperError("take profit must be above zero")
        if long and take_profit <= reference:
            raise PaperError(f"a long's take profit must be above {reference:g}")
        if not long and take_profit >= reference:
            raise PaperError(f"a short's take profit must be below {reference:g}")


def entry_triggered(order: PaperOrder, price: float) -> bool:
    """Buy limit fills at or below its price, sell limit at or above; stops are the reverse."""
    assert order.price is not None
    buy = order.side == "buy"
    if order.order_type == "limit":
        return price <= order.price if buy else price >= order.price
    return price >= order.price if buy else price <= order.price


# ---- orders -------------------------------------------------------------------------------


def place_order(
    s: Session,
    *,
    symbol: str,
    side: str,
    order_type: str,
    quantity: float,
    leverage: int,
    mark: float,
    price: float | None = None,
    stop_loss: float | None = None,
    take_profit: float | None = None,
    margin_mode: str = "isolated",
    note: str = "",
    marks: Mapping[str, float] | None = None,
) -> PaperOrder:
    """Place an entry order. `mark` is the current price, used for market fills and checks;
    `marks` are current prices of other symbols, so cross losses count against available funds."""
    if quantity <= 0:
        raise PaperError("quantity must be above zero")
    if not 1 <= leverage <= MAX_LEVERAGE:
        raise PaperError(f"leverage must be between 1 and {MAX_LEVERAGE}")
    if margin_mode not in ("isolated", "cross"):
        raise PaperError("margin mode must be isolated or cross")
    if mark <= 0:
        raise PaperError(f"no price for {symbol}")
    if order_type != "market" and (price is None or price <= 0):
        raise PaperError(f"a {order_type} order needs a price above zero")

    reference = mark if order_type == "market" else price
    assert reference is not None
    check_brackets(side, reference, stop_loss, take_profit)

    marks = {**(marks or {}), symbol: mark}
    account = get_account(s)
    order = PaperOrder(symbol=symbol, side=side, order_type=order_type, quantity=quantity,
                       price=price if order_type != "market" else None, leverage=leverage,
                       margin_mode=margin_mode, stop_loss=stop_loss, take_profit=take_profit, note=note,
                       status="pending")

    if order_type == "market":
        order.price = mark
        _need_funds(s, account, order, mark, marks=marks)
        s.add(order)
        s.flush()
        fill_order(s, order, mark, marks)
        return order

    needed = order_reserve(order, account.fee_rate)
    if needed > available(s, account, marks=marks) + EPS:
        raise PaperError(_funds_message(needed, available(s, account, marks=marks)))
    s.add(order)
    s.flush()
    if entry_triggered(order, mark):
        # Marketable already: a limit fills at the better current price, a stop triggers now.
        fill_order(s, order, mark, marks)
    return order


def _funds_message(needed: float, free: float) -> str:
    return f"not enough available balance: needs {needed:,.2f}, available {max(0.0, free):,.2f}"


def _need_funds(s: Session, account: PaperAccount, order: PaperOrder, price: float,
                exclude_order: int | None = None, marks: Mapping[str, float] | None = None) -> None:
    notional = order.quantity * price
    needed = notional / order.leverage + notional * account.fee_rate
    free = available(s, account, exclude_order, marks)
    if needed > free + EPS:
        raise PaperError(_funds_message(needed, free))


def fill_order(s: Session, order: PaperOrder, price: float,
               marks: Mapping[str, float] | None = None) -> PaperPosition:
    """Turn an order into a position at `price`. Raises PaperError if funds ran short."""
    account = get_account(s)
    _need_funds(s, account, order, price, exclude_order=order.id, marks=marks)
    side = position_side(order.side)
    notional = order.quantity * price
    fee = notional * account.fee_rate
    position = PaperPosition(
        symbol=order.symbol, side=side, quantity=order.quantity, entry_price=price, leverage=order.leverage,
        margin_mode=order.margin_mode, margin=notional / order.leverage, entry_fee=fee,
        liquidation_price=liquidation_price(side, price, order.leverage) if order.margin_mode == "isolated" else 0.0,
        stop_loss=order.stop_loss, take_profit=order.take_profit, note=order.note, opened_at=utcnow(),
    )
    s.add(position)
    account.balance -= fee
    s.flush()
    order.status, order.fill_price, order.filled_at, order.position_id = "filled", price, utcnow(), position.id
    return position


def cancel_order(s: Session, order: PaperOrder) -> None:
    if order.status != "pending":
        raise PaperError(f"order {order.id} is {order.status}, not pending")
    order.status = "canceled"


# ---- positions ----------------------------------------------------------------------------


def close_position(s: Session, position: PaperPosition, price: float, quantity: float | None = None,
                   reason: str = "manual", at: datetime | None = None) -> PaperTrade:
    """Close all of a position, or `quantity` of it, at `price`."""
    qty = position.quantity if quantity is None else quantity
    if qty <= 0:
        raise PaperError("quantity must be above zero")
    if qty > position.quantity * (1 + 1e-9):
        raise PaperError(f"position {position.id} only holds {position.quantity:g}")
    qty = min(qty, position.quantity)
    account = get_account(s)
    share = qty / position.quantity
    margin = position.margin * share
    entry_fee = position.entry_fee * share
    cross = position.margin_mode == "cross"

    gross = (price - position.entry_price) * qty * direction(position.side)
    if reason == "liquidation":
        exit_fee = 0.0
        if not cross:
            gross = -margin  # an isolated liquidation takes exactly the margin
    else:
        exit_fee = qty * price * account.fee_rate
        if not cross:
            gross = max(gross, -margin)  # isolated: never lose more than was put up

    trade = PaperTrade(
        position_id=position.id, symbol=position.symbol, side=position.side, quantity=qty,
        entry_price=position.entry_price, exit_price=price, leverage=position.leverage,
        margin_mode=position.margin_mode, margin=margin, gross_pnl=gross, fees=entry_fee + exit_fee,
        net_pnl=gross - entry_fee - exit_fee, reason=reason, note=position.note, opened_at=position.opened_at,
        closed_at=at or utcnow(),
    )
    s.add(trade)
    account.balance += gross - exit_fee

    if share >= 1 - 1e-9:
        s.delete(position)
    else:
        position.quantity -= qty
        position.margin -= margin
        position.entry_fee -= entry_fee
    s.flush()
    if cross:
        _protect_balance(s, account, trade)
    return trade


def _protect_balance(s: Session, account: PaperAccount, trade: PaperTrade) -> None:
    """Cross losses stop at the cross pool: they never eat isolated margins or go below zero."""
    floor = sum(p.margin for p in positions(s, "isolated"))
    deficit = floor - account.balance
    if deficit > EPS:
        account.balance += deficit
        trade.gross_pnl += deficit
        trade.net_pnl += deficit


def set_brackets(position: PaperPosition, mark: float | None, changes: dict[str, float | None]) -> None:
    stop_loss = changes.get("stop_loss", position.stop_loss)
    take_profit = changes.get("take_profit", position.take_profit)
    # Against the current price when known: a stop already crossed would fire at once.
    check_brackets(position.side, mark or position.entry_price, stop_loss, take_profit)
    position.stop_loss, position.take_profit = stop_loss, take_profit


# ---- price updates ------------------------------------------------------------------------


def cross_breached(s: Session, marks: Mapping[str, float]) -> bool:
    cross = positions(s, "cross")
    if not cross:
        return False
    account = get_account(s)
    return cross_pool(s, account) + cross_unrealized(s, marks) <= cross_maintenance(cross)


def liquidate_cross(s: Session, marks: Mapping[str, float]) -> list[Fill]:
    """If the cross account is below maintenance, close every cross position at its mark and
    take what is left of the cross pool."""
    if not cross_breached(s, marks):
        return []
    account = get_account(s)
    fills: list[Fill] = []
    trades: list[PaperTrade] = []
    for p in positions(s, "cross"):
        price = marks.get(p.symbol, p.entry_price)
        side, qty, symbol = p.side, p.quantity, p.symbol
        trades.append(close_position(s, p, price, reason="liquidation"))
        fills.append(Fill("liquidation", symbol, f"Cross liquidation: {side} {qty:g} {symbol} closed at {price:g}"))
    # The liquidation also takes the remaining cross pool (the maintenance margin), as on exchanges.
    remaining = cross_pool(s, account)
    if remaining > EPS and trades:
        account.balance -= remaining
        trades[-1].gross_pnl -= remaining
        trades[-1].net_pnl -= remaining
    for f, t in zip(fills, trades, strict=True):
        f.pnl = t.net_pnl
        f.message += f", P&L {t.net_pnl:+,.2f}"
    return fills


def process_price(s: Session, symbol: str, price: float, marks: Mapping[str, float] | None = None) -> list[Fill]:
    """Fill pending orders and fire liquidations, stops and targets that `price` reaches.
    `marks` are the latest prices of other symbols (for cross margin)."""
    marks = {**(marks or {}), symbol: price}
    fills: list[Fill] = []
    orders = s.scalars(select(PaperOrder).where(PaperOrder.symbol == symbol, PaperOrder.status == "pending")
                       .order_by(PaperOrder.id)).all()
    for order in orders:
        if not entry_triggered(order, price):
            continue
        assert order.price is not None
        # A limit fills at its price (or better if the price gapped through it); a stop at market.
        fill_at = price if order.order_type == "stop" else (
            min(order.price, price) if order.side == "buy" else max(order.price, price))
        label = f"{order.order_type} {order.side} {order.quantity:g} {symbol}"
        try:
            with s.begin_nested():
                fill_order(s, order, fill_at, marks)
            fills.append(Fill("order_filled", symbol, f"{label.capitalize()} filled at {fill_at:g}"))
        except PaperError as exc:
            order.status, order.reject_reason = "rejected", str(exc)
            fills.append(Fill("order_rejected", symbol, f"{label.capitalize()} rejected: {exc}"))

    fills += liquidate_cross(s, marks)

    for p in s.scalars(select(PaperPosition).where(PaperPosition.symbol == symbol).order_by(PaperPosition.id)).all():
        long = p.side == "long"
        isolated = p.margin_mode == "isolated"
        if isolated and ((price <= p.liquidation_price) if long else (price >= p.liquidation_price)):
            reason, exit_price = "liquidation", p.liquidation_price
        elif p.stop_loss is not None and ((price <= p.stop_loss) if long else (price >= p.stop_loss)):
            reason, exit_price = "stop_loss", price  # a stop becomes a market order: no better than now
        elif p.take_profit is not None and ((price >= p.take_profit) if long else (price <= p.take_profit)):
            reason, exit_price = "take_profit", p.take_profit
        else:
            continue
        side, qty = p.side, p.quantity
        trade = close_position(s, p, exit_price, reason=reason)
        what = {"liquidation": "Liquidated", "stop_loss": "Stop loss hit", "take_profit": "Take profit hit"}[reason]
        fills.append(Fill(reason, symbol, f"{what}: {side} {qty:g} {symbol} closed at {exit_price:g}, "
                                          f"P&L {trade.net_pnl:+,.2f}", trade.net_pnl))
    return fills


@dataclass(slots=True)
class CrossSnapshot:
    """What the engine needs to test cross health on every tick without a database read."""

    pool: float
    maintenance: float
    positions: list[tuple[str, str, float, float]]  # symbol, side, quantity, entry

    def breached(self, marks: Mapping[str, float]) -> bool:
        pnl = sum((marks.get(sym, entry) - entry) * qty * direction(side) for sym, side, qty, entry in self.positions)
        return bool(self.positions) and self.pool + pnl <= self.maintenance


def cross_snapshot(s: Session) -> CrossSnapshot:
    cross = positions(s, "cross")
    return CrossSnapshot(cross_pool(s, get_account(s)) if cross else 0.0, cross_maintenance(cross),
                         [(p.symbol, p.side, p.quantity, p.entry_price) for p in cross])


def trigger_levels(s: Session) -> dict[str, tuple[float, float]]:
    """Per symbol: (fire when price ≥ this, fire when price ≤ this). Lets the engine skip quiet ticks.
    Every symbol with a position or order is listed, so its price is watched."""
    levels: dict[str, tuple[float, float]] = {}

    def add(symbol: str, above: float | None = None, below: float | None = None) -> None:
        up, down = levels.get(symbol, (float("inf"), float("-inf")))
        if above is not None:
            up = min(up, above)
        if below is not None:
            down = max(down, below)
        levels[symbol] = (up, down)

    for o in s.scalars(select(PaperOrder).where(PaperOrder.status == "pending")):
        fires_above = (o.side == "buy") == (o.order_type == "stop")
        add(o.symbol, above=o.price) if fires_above else add(o.symbol, below=o.price)
    for p in positions(s):
        liq = p.liquidation_price if p.margin_mode == "isolated" else None
        if p.side == "long":
            below = max(x for x in (liq, p.stop_loss, float("-inf")) if x is not None)
            add(p.symbol, above=p.take_profit, below=below if below > float("-inf") else None)
        else:
            above = min(x for x in (liq, p.stop_loss, float("inf")) if x is not None)
            add(p.symbol, above=above if above < float("inf") else None, below=p.take_profit)
    return levels
