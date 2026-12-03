"""Broker emulator for `strategy()` scripts (backtesting).

Follows TradingView's model so Pine strategies behave as their authors expect:

- The script runs at each bar's close. Orders it places are filled from the *next* bar on.
- Market orders fill at the next bar's open (or at this bar's close with `process_orders_on_close`,
  or with `immediately=true` on `strategy.close`).
- Stop and limit orders are checked against a price path inside each bar: open → nearer extreme →
  other extreme → close. A stop that the open has already gapped through fills at the open.
- `strategy.entry` reverses an opposite position; same-direction entries are limited by `pyramiding`.
- `strategy.exit` brackets (stop / limit / loss / profit / trailing) attach to open trades by entry id,
  stay pending until they fill, and can fill on the same bar the entry filled.
- Commission and slippage are charged on every fill. Equity is marked to the close of each bar.
"""

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from app.features.scripts.pinelite.errors import PineError

if TYPE_CHECKING:
    from app.features.scripts.pinelite.runtime import Runtime

LONG, SHORT = 1, -1
EPS = 1e-12
MAX_FILLS_PER_BAR = 500


@dataclass
class Settings:
    initial_capital: float = 1_000_000.0
    qty_type: str = "fixed"  # fixed | cash | percent_of_equity
    qty_value: float = 1.0
    pyramiding: int = 0
    commission_type: str = "percent"  # percent | cash_per_contract | cash_per_order
    commission_value: float = 0.0
    slippage: int = 0  # ticks
    process_orders_on_close: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "initialCapital": self.initial_capital, "qtyType": self.qty_type, "qtyValue": self.qty_value,
            "pyramiding": self.pyramiding, "commissionType": self.commission_type,
            "commissionValue": self.commission_value, "slippage": self.slippage,
            "processOrdersOnClose": self.process_orders_on_close,
        }


# Tester overrides (camelCase from the API) → Settings fields.
OVERRIDE_FIELDS = {
    "initialCapital": "initial_capital", "qtyType": "qty_type", "qtyValue": "qty_value",
    "pyramiding": "pyramiding", "commissionType": "commission_type", "commissionValue": "commission_value",
    "slippage": "slippage", "processOrdersOnClose": "process_orders_on_close",
}


@dataclass
class Order:
    id: str
    kind: str  # entry | order | exit
    seq: int
    direction: int = 0
    qty: float | None = None
    limit: float | None = None
    stop: float | None = None
    comment: str | None = None
    oca_name: str | None = None
    oca_type: str | None = None  # "cancel": filling one cancels the rest of the group
    # strategy.exit
    from_entry: str = ""
    qty_percent: float | None = None
    profit: float | None = None
    loss: float | None = None
    trail_price: float | None = None
    trail_points: float | None = None
    trail_offset: float | None = None
    comment_profit: str | None = None
    comment_loss: str | None = None
    comment_trailing: str | None = None


@dataclass
class Trade:
    entry_id: str
    direction: int
    qty: float
    entry_price: float
    entry_bar: int
    entry_time: int
    entry_comment: str | None
    entry_commission: float
    exit_id: str | None = None
    exit_price: float | None = None
    exit_bar: int | None = None
    exit_time: int | None = None
    exit_comment: str | None = None
    exit_commission: float = 0.0
    pnl: float = 0.0
    best: float = 0.0  # most favourable price reached while open
    worst: float = 0.0  # most adverse price reached while open
    # Trailing-stop state per exit order id: [activated, extreme price]
    trail: dict[str, list[Any]] = field(default_factory=dict)
    # Exit orders that already filled (partially) against this trade; each fills once per trade.
    done_exits: set[str] = field(default_factory=set)

    def as_dict(self, number: int) -> dict[str, Any]:
        d = self.direction
        cost = self.entry_price * self.qty
        runup = max(0.0, d * (self.best - self.entry_price) * self.qty)
        drawdown = max(0.0, -d * (self.worst - self.entry_price) * self.qty)
        return {
            "number": number,
            "direction": "long" if d == LONG else "short",
            "qty": self.qty,
            "entryId": self.entry_id, "entryPrice": self.entry_price, "entryTime": self.entry_time,
            "entryBar": self.entry_bar, "entryComment": self.entry_comment,
            "exitId": self.exit_id, "exitPrice": self.exit_price, "exitTime": self.exit_time,
            "exitBar": self.exit_bar, "exitComment": self.exit_comment,
            "commission": self.entry_commission + self.exit_commission,
            "pnl": self.pnl, "pnlPercent": self.pnl / cost * 100 if cost else 0.0,
            "runup": runup, "drawdown": drawdown,
            "open": self.exit_time is None,
        }


@dataclass
class _Trigger:
    at: float  # 0..1 position along the current path segment
    price: float  # fill price
    seq: int
    order: Order
    trade: Trade | None = None  # exits: the trade being closed
    reason: str = ""  # exits: stop | limit | trail


def infer_mintick(*series: list[float]) -> float:
    """Smallest price step, guessed from the decimals the recent prices are quoted with."""
    decimals = 0
    for p in (p for prices in series for p in prices[-500:]):
        text = f"{p:.10f}".rstrip("0")
        decimals = max(decimals, len(text.split(".")[1]) if "." in text else 0)
    return 10.0 ** -min(decimals, 8)


class Broker:
    def __init__(self, rt: "Runtime", settings: Settings, active_from: int | None = None) -> None:
        self.rt = rt
        self.s = settings
        self.active_from = active_from
        self.mintick = infer_mintick(rt.bars.open, rt.bars.high, rt.bars.low, rt.bars.close)
        self.seq = 0
        self.entries: dict[str, Order] = {}  # strategy.entry / strategy.order, by id
        self.exits: dict[str, Order] = {}  # strategy.exit, by id
        self.closes: list[tuple[str | None, str | None, float | None, float | None]] = []  # next-open market closes
        self.close_now: list[tuple[str | None, str | None, float | None, float | None]] = []  # at this close
        self.open_trades: list[Trade] = []
        self.closed: list[Trade] = []
        self.netprofit = 0.0
        self.gross_profit = 0.0
        self.gross_loss = 0.0
        self.commission_paid = 0.0
        self.equity: list[float | None] = [None] * rt.n
        self.hist: dict[str, list[Any]] = {}
        self.peak_equity = settings.initial_capital
        self.max_drawdown = 0.0
        self.max_runup = 0.0
        self.trough_equity = settings.initial_capital
        self.fills_this_bar = 0

    # ---- order placement (called by the strategy.* built-ins) --------------------------------

    def _next_seq(self) -> int:
        self.seq += 1
        return self.seq

    def place_entry(self, kind: str, id: str, direction: int, qty: Any, limit: Any, stop: Any, comment: Any,
                    oca_name: Any = None, oca_type: Any = None) -> None:
        if direction not in (LONG, SHORT):
            raise PineError(f"strategy.{kind}: direction must be strategy.long or strategy.short")
        if qty is not None and qty <= 0:
            return
        old = self.entries.get(id)
        self.entries[id] = Order(id=id, kind=kind, seq=old.seq if old else self._next_seq(), direction=direction,
                                 qty=qty, limit=limit, stop=stop, comment=comment,
                                 oca_name=oca_name or None, oca_type=oca_type)

    def place_exit(self, id: str, **kw: Any) -> None:
        old = self.exits.get(id)
        order = Order(id=id, kind="exit", seq=old.seq if old else self._next_seq(), **kw)
        if all(getattr(order, k) is None for k in ("limit", "stop", "profit", "loss", "trail_price", "trail_points")):
            return  # Pine ignores an exit with no price levels
        self.exits[id] = order

    def place_close(self, entry_id: str | None, comment: Any, qty: Any, qty_percent: Any, immediately: bool) -> None:
        item = (entry_id, comment, qty, qty_percent)
        if immediately or self.s.process_orders_on_close:
            self.close_now.append(item)
        else:
            self.closes.append(item)

    def cancel(self, id: str | None) -> None:
        if id is None:
            self.entries.clear()
            self.exits.clear()
            return
        self.entries.pop(id, None)
        self.exits.pop(id, None)

    # ---- state ------------------------------------------------------------------------------

    @property
    def position_size(self) -> float:
        return sum(t.direction * t.qty for t in self.open_trades)

    def position_avg_price(self) -> float | None:
        qty = sum(t.qty for t in self.open_trades)
        if qty <= EPS:
            return None
        return sum(t.entry_price * t.qty for t in self.open_trades) / qty

    def open_profit(self, price: float) -> float:
        return sum(t.direction * (price - t.entry_price) * t.qty for t in self.open_trades)

    def equity_at(self, price: float) -> float:
        return self.s.initial_capital + self.netprofit + self.open_profit(price)

    def _active(self, i: int) -> bool:
        return self.active_from is None or self.rt.bars.time[i] >= self.active_from

    # ---- fills ------------------------------------------------------------------------------

    def _commission(self, qty: float, price: float) -> float:
        v = self.s.commission_value or 0.0
        if self.s.commission_type == "cash_per_contract":
            return qty * v
        if self.s.commission_type == "cash_per_order":
            return v
        return qty * price * v / 100

    def _default_qty(self, price: float) -> float:
        v = self.s.qty_value
        if self.s.qty_type == "cash":
            return v / price if price else 0.0
        if self.s.qty_type == "percent_of_equity":
            return max(0.0, self.equity_at(price)) * v / 100 / price if price else 0.0
        return v

    def _slip(self, price: float, side: int) -> float:
        return price + side * self.s.slippage * self.mintick

    def _open(self, order: Order, qty: float, price: float, i: int) -> Trade | None:
        if qty <= EPS:
            return None
        fee = self._commission(qty, price)
        self.commission_paid += fee
        trade = Trade(entry_id=order.id, direction=order.direction, qty=qty, entry_price=price, entry_bar=i,
                      entry_time=self.rt.bars.time[i], entry_comment=order.comment, entry_commission=fee,
                      best=price, worst=price)
        self.open_trades.append(trade)
        return trade

    def _close(self, trade: Trade, qty: float, price: float, i: int, exit_id: str | None, comment: str | None) -> None:
        qty = min(qty, trade.qty)
        if qty <= EPS:
            return
        share = qty / trade.qty
        entry_fee = trade.entry_commission * share
        exit_fee = self._commission(qty, price)
        self.commission_paid += exit_fee
        pnl = trade.direction * (price - trade.entry_price) * qty - entry_fee - exit_fee
        done = Trade(entry_id=trade.entry_id, direction=trade.direction, qty=qty, entry_price=trade.entry_price,
                     entry_bar=trade.entry_bar, entry_time=trade.entry_time, entry_comment=trade.entry_comment,
                     entry_commission=entry_fee, exit_id=exit_id, exit_price=price, exit_bar=i,
                     exit_time=self.rt.bars.time[i], exit_comment=comment, exit_commission=exit_fee, pnl=pnl,
                     best=trade.best, worst=trade.worst)
        self.closed.append(done)
        self.netprofit += pnl
        if pnl >= 0:
            self.gross_profit += pnl
        else:
            self.gross_loss -= pnl
        trade.qty -= qty
        trade.entry_commission -= entry_fee
        if trade.qty <= EPS:
            self.open_trades.remove(trade)

    def _fill_entry(self, order: Order, price: float, i: int, market: bool) -> None:
        """Execute an entry/order at `price` (slippage applied to market and stop fills)."""
        if market or order.stop is not None:
            price = self._slip(price, order.direction)
        pos = self.position_size
        d = order.direction
        self.entries.pop(order.id, None)
        if order.oca_name and order.oca_type == "cancel":
            for key in [k for k, o in self.entries.items() if o.oca_name == order.oca_name]:
                del self.entries[key]
        if order.kind == "entry":
            if pos * d < -EPS:  # reverse: flatten the opposite side first
                for t in list(self.open_trades):
                    self._close(t, t.qty, price, i, order.id, order.comment or order.id)
            elif pos * d > EPS:
                same = sum(1 for t in self.open_trades if t.direction == d)
                if same >= max(1, self.s.pyramiding):
                    return  # pyramiding limit: the order is rejected
            qty = order.qty if order.qty is not None else self._default_qty(price)
            self._open(order, qty, price, i)
            return
        # strategy.order: nets against the position, no reversal rules.
        qty = order.qty if order.qty is not None else self._default_qty(price)
        if pos * d < -EPS:
            for t in list(self.open_trades):
                if qty <= EPS:
                    break
                take = min(t.qty, qty)
                self._close(t, take, price, i, order.id, order.comment or order.id)
                qty -= take
        if qty > EPS:
            self._open(order, qty, price, i)

    def _run_closes(self, items: list[tuple[str | None, str | None, float | None, float | None]],
                    price: float, i: int) -> None:
        for entry_id, comment, qty, qty_percent in items:
            label = comment or ("Close" if entry_id is None else f"Close {entry_id}")
            targets = [t for t in self.open_trades if entry_id is None or t.entry_id == entry_id]
            total = sum(t.qty for t in targets)
            want = total if qty is None else min(qty, total)
            if qty_percent is not None:
                want = total * max(0.0, min(100.0, qty_percent)) / 100
            for t in targets:
                if want <= EPS:
                    break
                take = min(t.qty, want)
                self._close(t, take, self._slip(price, -t.direction), i, entry_id or "Close", label)
                want -= take
        items.clear()

    # ---- intrabar path ----------------------------------------------------------------------

    @staticmethod
    def _rising(price: float, a: float, b: float) -> float | None:
        """Where on a→b price first reaches >= `price` (None if never)."""
        if a >= price - EPS:
            return 0.0
        if b >= price and b > a:
            return (price - a) / (b - a)
        return None

    @staticmethod
    def _falling(price: float, a: float, b: float) -> float | None:
        if a <= price + EPS:
            return 0.0
        if b <= price and b < a:
            return (a - price) / (a - b)
        return None

    def _exit_levels(self, order: Order, t: Trade) -> tuple[float | None, float | None, float | None]:
        """(stop, limit, trailing stop) prices of exit `order` for trade `t`."""
        d, tick = t.direction, self.mintick
        stop = order.stop
        if stop is None and order.loss is not None:
            stop = t.entry_price - d * order.loss * tick
        limit = order.limit
        if limit is None and order.profit is not None:
            limit = t.entry_price + d * order.profit * tick
        trail = None
        state = t.trail.get(order.id)
        if state and state[0] and order.trail_offset is not None:
            trail = state[1] - d * order.trail_offset * tick
        return stop, limit, trail

    def _triggers(self, a: float, b: float) -> list[_Trigger]:
        out: list[_Trigger] = []
        for o in self.entries.values():
            if o.stop is None and o.limit is None:
                continue
            buy = o.direction == LONG
            if o.stop is not None:  # stop (or the stop leg of a stop-limit)
                at = self._rising(o.stop, a, b) if buy else self._falling(o.stop, a, b)
                if at is not None:
                    out.append(_Trigger(at, a if at == 0 else o.stop, o.seq, o, reason="stop"))
            elif o.limit is not None:
                at = self._falling(o.limit, a, b) if buy else self._rising(o.limit, a, b)
                if at is not None:
                    out.append(_Trigger(at, a if at == 0 else o.limit, o.seq, o, reason="limit"))
        for o in self.exits.values():
            for t in self.open_trades:
                if (o.from_entry and t.entry_id != o.from_entry) or o.id in t.done_exits:
                    continue
                stop, limit, trail = self._exit_levels(o, t)
                long_ = t.direction == LONG
                for level, reason in ((stop, "stop"), (trail, "trail")):
                    if level is None:
                        continue
                    at = self._falling(level, a, b) if long_ else self._rising(level, a, b)
                    if at is not None:
                        out.append(_Trigger(at, a if at == 0 else level, o.seq - 1_000_000, o, t, reason))
                if limit is not None:
                    at = self._rising(limit, a, b) if long_ else self._falling(limit, a, b)
                    if at is not None:
                        out.append(_Trigger(at, a if at == 0 else limit, o.seq - 1_000_000, o, t, "limit"))
        return out

    def _fire(self, trig: _Trigger, i: int) -> None:
        o = trig.order
        if o.kind != "exit":
            if o.stop is not None and o.limit is not None and trig.reason == "stop":
                o.stop = None  # stop-limit: the stop leg converts it into a limit order
                return
            self._fill_entry(o, trig.price, i, market=False)
            return
        t = trig.trade
        assert t is not None
        comment = {"stop": o.comment_loss, "limit": o.comment_profit, "trail": o.comment_trailing}[trig.reason]
        qty = t.qty if o.qty is None and o.qty_percent is None else (
            min(o.qty, t.qty) if o.qty is not None else t.qty * max(0.0, min(100.0, o.qty_percent or 0)) / 100
        )
        price = self._slip(trig.price, -t.direction) if trig.reason != "limit" else trig.price
        t.done_exits.add(o.id)
        self._close(t, qty, price, i, o.id, comment or o.comment or o.id)
        # A bracket is done once every trade it applies to has used it.
        if not any((not o.from_entry or x.entry_id == o.from_entry) and o.id not in x.done_exits
                   for x in self.open_trades):
            self.exits.pop(o.id, None)

    def _update_trails(self, a: float, b: float) -> None:
        hi, lo = max(a, b), min(a, b)
        for o in self.exits.values():
            if o.trail_offset is None or (o.trail_price is None and o.trail_points is None):
                continue
            for t in self.open_trades:
                if o.from_entry and t.entry_id != o.from_entry:
                    continue
                d = t.direction
                activation = o.trail_price if o.trail_price is not None else t.entry_price + d * o.trail_points * self.mintick
                state = t.trail.setdefault(o.id, [False, None])
                favourable = hi if d == LONG else lo
                if not state[0] and d * (favourable - activation) >= 0:
                    state[0], state[1] = True, favourable
                elif state[0]:
                    state[1] = max(state[1], hi) if d == LONG else min(state[1], lo)

    def _walk(self, a: float, b: float, i: int) -> None:
        start = a
        while self.fills_this_bar < MAX_FILLS_PER_BAR:
            triggers = self._triggers(start, b)
            if not triggers:
                break
            trig = min(triggers, key=lambda x: (x.at, x.seq))
            self.fills_this_bar += 1
            self._fire(trig, i)
            # Continue from the fill point; gap fills (at == 0) stay at the segment start.
            if trig.at > 0:
                start = trig.price
        self._update_trails(a, b)

    # ---- per-bar hooks (called by the runtime) ---------------------------------------------

    def open_bar(self, i: int) -> None:
        """Fill what the previous bar's close left pending, walking this bar's price path."""
        self.fills_this_bar = 0
        if not self._active(i):
            self.entries.clear()
            self.exits.clear()
            self.closes.clear()
            return
        b = self.rt.bars
        o, h, lo, c = b.open[i], b.high[i], b.low[i], b.close[i]
        # Market orders first, at the open, in the order they were placed.
        if self.closes:
            self._run_closes(self.closes, o, i)
        for order in sorted([x for x in self.entries.values() if x.stop is None and x.limit is None],
                            key=lambda x: x.seq):
            self._fill_entry(order, o, i, market=True)
        first, second = (h, lo) if abs(h - o) <= abs(o - lo) else (lo, h)
        for a, z in ((o, first), (first, second), (second, c)):
            self._walk(a, z, i)
        for t in self.open_trades:
            t.best = max(t.best, h) if t.direction == LONG else min(t.best, lo)
            t.worst = min(t.worst, lo) if t.direction == LONG else max(t.worst, h)

    def close_bar(self, i: int) -> None:
        """Fill orders meant for this bar's close, then mark equity to the close."""
        c = self.rt.bars.close[i]
        if self._active(i):
            if self.close_now:
                self._run_closes(self.close_now, c, i)
            if self.s.process_orders_on_close:
                for order in sorted([x for x in self.entries.values() if x.stop is None and x.limit is None],
                                    key=lambda x: x.seq):
                    self._fill_entry(order, c, i, market=True)
            eq = self.equity_at(c)
            self.equity[i] = eq
            self.peak_equity = max(self.peak_equity, eq)
            self.max_drawdown = max(self.max_drawdown, self.peak_equity - eq)
            self.trough_equity = min(self.trough_equity, eq)
            self.max_runup = max(self.max_runup, eq - self.trough_equity)
        else:
            self.close_now.clear()
        for name in STRATEGY_VARS:
            self.hist.setdefault(name, []).append(self.var(name))

    # ---- strategy.* variables ---------------------------------------------------------------

    def var(self, name: str) -> Any:
        c = self.rt.bars.close[self.rt.bar]
        wins = sum(1 for t in self.closed if t.pnl > 0)
        losses = sum(1 for t in self.closed if t.pnl < 0)
        match name:
            case "strategy.position_size":
                return self.position_size
            case "strategy.position_avg_price":
                return self.position_avg_price()
            case "strategy.position_entry_name":
                return self.open_trades[-1].entry_id if self.open_trades else ""
            case "strategy.equity":
                return self.equity_at(c)
            case "strategy.netprofit":
                return self.netprofit
            case "strategy.netprofit_percent":
                return self.netprofit / self.s.initial_capital * 100
            case "strategy.openprofit":
                return self.open_profit(c)
            case "strategy.grossprofit":
                return self.gross_profit
            case "strategy.grossloss":
                return self.gross_loss
            case "strategy.closedtrades":
                return len(self.closed)
            case "strategy.opentrades":
                return len(self.open_trades)
            case "strategy.wintrades":
                return wins
            case "strategy.losstrades":
                return losses
            case "strategy.eventrades":
                return len(self.closed) - wins - losses
            case "strategy.initial_capital":
                return self.s.initial_capital
            case "strategy.max_drawdown":
                return self.max_drawdown
            case "strategy.max_runup":
                return self.max_runup
        raise KeyError(name)

    def history(self, name: str, n: int) -> Any:
        if n == 0:
            return self.var(name)
        j = self.rt.bar - n
        values = self.hist.get(name, [])
        return values[j] if 0 <= j < len(values) else None

    # ---- result -----------------------------------------------------------------------------

    def report(self) -> dict[str, Any]:
        trades = sorted(self.closed, key=lambda t: (t.exit_bar or 0, t.entry_bar))
        rows = [t.as_dict(k + 1) for k, t in enumerate(trades)]
        last = self.rt.bars.close[-1] if self.rt.n else 0.0
        for t in self.open_trades:
            row = t.as_dict(len(rows) + 1)
            row["pnl"] = t.direction * (last - t.entry_price) * t.qty - t.entry_commission
            cost = t.entry_price * t.qty
            row["pnlPercent"] = row["pnl"] / cost * 100 if cost else 0.0
            rows.append(row)
        return {
            "settings": self.s.as_dict(),
            "trades": rows,
            "equity": self.equity,
            "commissionPaid": self.commission_paid,
            "mintick": self.mintick,
            "activeFrom": self.active_from,
        }


STRATEGY_VARS = (
    "strategy.position_size", "strategy.position_avg_price", "strategy.position_entry_name", "strategy.equity",
    "strategy.netprofit", "strategy.netprofit_percent", "strategy.openprofit", "strategy.grossprofit",
    "strategy.grossloss", "strategy.closedtrades", "strategy.opentrades", "strategy.wintrades",
    "strategy.losstrades", "strategy.eventrades", "strategy.initial_capital", "strategy.max_drawdown",
    "strategy.max_runup",
)
