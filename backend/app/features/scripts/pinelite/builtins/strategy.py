"""`strategy()` and the `strategy.*` order functions, backed by the broker emulator."""

from typing import Any

from app.features.scripts.pinelite.builtins import CONSTANTS, Ctx, builtin
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.strategy import LONG, OVERRIDE_FIELDS, SHORT, Broker, Settings

CONSTANTS.update({
    "strategy.long": "long", "strategy.short": "short",
    "strategy.fixed": "fixed", "strategy.cash": "cash", "strategy.percent_of_equity": "percent_of_equity",
    "strategy.commission.percent": "percent", "strategy.commission.cash_per_contract": "cash_per_contract",
    "strategy.commission.cash_per_order": "cash_per_order",
    "strategy.direction.all": "all", "strategy.direction.long": "long", "strategy.direction.short": "short",
    "strategy.oca.none": "none", "strategy.oca.cancel": "cancel", "strategy.oca.reduce": "reduce",
})

DIRECTIONS = {"long": LONG, "short": SHORT}


def _num(value: Any, default: float) -> float:
    return default if value is None else float(value)


@builtin("strategy")
def strategy(c: Ctx, title: Any, shorttitle: Any = None, overlay: Any = False, format: Any = None,
             precision: Any = None, scale: Any = None, pyramiding: Any = 0, calc_on_order_fills: Any = False,
             calc_on_every_tick: Any = False, max_bars_back: Any = None, backtest_fill_limits_assumption: Any = 0,
             default_qty_type: Any = "fixed", default_qty_value: Any = 1, initial_capital: Any = 1_000_000,
             currency: Any = None, slippage: Any = 0, commission_type: Any = "percent", commission_value: Any = 0,
             process_orders_on_close: Any = False, close_entries_rule: Any = "FIFO", **rest: Any) -> None:
    rt = c.rt
    if c.bar != 0 or rt.broker is not None:
        return
    rt.meta.update({"title": title, "shortTitle": shorttitle, "overlay": bool(overlay), "precision": precision,
                    "format": format, "kind": "strategy"})
    rt.max_lines = max(1, min(500, int(rest.get("max_lines_count") or 50)))
    rt.max_boxes = max(1, min(500, int(rest.get("max_boxes_count") or 50)))
    rt.max_labels = max(1, min(500, int(rest.get("max_labels_count") or 50)))
    settings = Settings(
        initial_capital=_num(initial_capital, 1_000_000), qty_type=str(default_qty_type or "fixed"),
        qty_value=_num(default_qty_value, 1), pyramiding=int(pyramiding or 0),
        commission_type=str(commission_type or "percent"), commission_value=_num(commission_value, 0),
        slippage=int(slippage or 0), process_orders_on_close=bool(process_orders_on_close),
    )
    # Values set in the strategy tester win over the script's own.
    for key, value in (rt.strategy_overrides or {}).items():
        attr = OVERRIDE_FIELDS.get(key)
        if attr is not None and value is not None:
            setattr(settings, attr, type(getattr(settings, attr))(value))
    rt.broker = Broker(rt, settings, active_from=rt.strategy_from)
    rt.meta["strategy"] = settings.as_dict()


def _broker(c: Ctx, fn: str) -> Broker:
    broker = c.rt.broker
    if broker is None:
        raise PineError(f"strategy.{fn}() needs a strategy() declaration instead of indicator()")
    return broker


def _direction(value: Any, fn: str) -> int:
    d = DIRECTIONS.get(value) if isinstance(value, str) else (LONG if value is True else None)
    if d is None:
        raise PineError(f"strategy.{fn}: direction must be strategy.long or strategy.short")
    return d


def _place(kind: str, c: Ctx, id: Any, direction: Any, qty: Any, limit: Any, stop: Any, comment: Any,
           when: Any, oca_name: Any = None, oca_type: Any = None) -> None:
    broker = _broker(c, kind)
    if when is False or id is None:
        return
    d = _direction(direction, kind)
    allowed = broker_allowed(c)
    if kind == "entry" and allowed not in ("all", "long" if d == LONG else "short"):
        # Pine: an entry in a disallowed direction only closes the opposite position.
        if broker.position_size * d < 0:
            broker.place_close(None, comment or str(id), None, None, immediately=False)
        return
    broker.place_entry(kind, str(id), d, qty, limit, stop, comment, oca_name, oca_type)


def broker_allowed(c: Ctx) -> str:
    return str(c.rt.meta.get("allowEntryIn", "all"))


@builtin("strategy.entry")
def entry(c: Ctx, id: Any, direction: Any, qty: Any = None, limit: Any = None, stop: Any = None,
          oca_name: Any = None, oca_type: Any = None, comment: Any = None, alert_message: Any = None,
          disable_alert: Any = False, when: Any = True) -> None:
    _place("entry", c, id, direction, qty, limit, stop, comment, when, oca_name, oca_type)


@builtin("strategy.order")
def order(c: Ctx, id: Any, direction: Any, qty: Any = None, limit: Any = None, stop: Any = None,
          oca_name: Any = None, oca_type: Any = None, comment: Any = None, alert_message: Any = None,
          disable_alert: Any = False, when: Any = True) -> None:
    _place("order", c, id, direction, qty, limit, stop, comment, when, oca_name, oca_type)


@builtin("strategy.exit")
def exit_(c: Ctx, id: Any, from_entry: Any = "", qty: Any = None, qty_percent: Any = None, profit: Any = None,
          limit: Any = None, loss: Any = None, stop: Any = None, trail_price: Any = None, trail_points: Any = None,
          trail_offset: Any = None, oca_name: Any = None, comment: Any = None, comment_profit: Any = None,
          comment_loss: Any = None, comment_trailing: Any = None, alert_message: Any = None,
          alert_profit: Any = None, alert_loss: Any = None, alert_trailing: Any = None,
          disable_alert: Any = False, when: Any = True) -> None:
    broker = _broker(c, "exit")
    if when is False or id is None:
        return
    broker.place_exit(
        str(id), from_entry=str(from_entry or ""), qty=qty, qty_percent=qty_percent, profit=profit, limit=limit,
        loss=loss, stop=stop, trail_price=trail_price, trail_points=trail_points, trail_offset=trail_offset,
        comment=comment, comment_profit=comment_profit, comment_loss=comment_loss,
        comment_trailing=comment_trailing,
    )


@builtin("strategy.close")
def close(c: Ctx, id: Any, comment: Any = None, qty: Any = None, qty_percent: Any = None,
          alert_message: Any = None, immediately: Any = False, disable_alert: Any = False, when: Any = True) -> None:
    broker = _broker(c, "close")
    if when is False or id is None:
        return
    if any(t.entry_id == str(id) for t in broker.open_trades) or broker.position_size == 0:
        broker.place_close(str(id), comment, qty, qty_percent, bool(immediately))


@builtin("strategy.close_all")
def close_all(c: Ctx, comment: Any = None, alert_message: Any = None, immediately: Any = False,
              disable_alert: Any = False, when: Any = True) -> None:
    broker = _broker(c, "close_all")
    if when is False or not broker.open_trades:
        return
    broker.place_close(None, comment, None, None, bool(immediately))


@builtin("strategy.cancel")
def cancel(c: Ctx, id: Any, when: Any = True) -> None:
    if when is not False and id is not None:
        _broker(c, "cancel").cancel(str(id))


@builtin("strategy.cancel_all")
def cancel_all(c: Ctx, when: Any = True) -> None:
    if when is not False:
        _broker(c, "cancel_all").cancel(None)


@builtin("strategy.risk.allow_entry_in")
def allow_entry_in(c: Ctx, value: Any) -> None:
    c.rt.meta["allowEntryIn"] = value or "all"


def _risk_noop(c: Ctx, *args: Any, **kwargs: Any) -> None:
    if not c.state.get("warned"):
        c.state["warned"] = True
        c.rt.warnings.append("strategy.risk.* limits other than allow_entry_in are ignored")


for _name in ("max_drawdown", "max_intraday_loss", "max_cons_loss_days", "max_intraday_filled_orders",
              "max_position_size"):
    builtin(f"strategy.risk.{_name}")(_risk_noop)


# ---- trade inspection: strategy.closedtrades.* / strategy.opentrades.* -----------------------


def _trade(c: Ctx, which: str, n: Any) -> Any:
    broker = _broker(c, which)
    trades = broker.closed if which == "closedtrades" else broker.open_trades
    if n is None:
        return None
    k = int(n)
    return trades[k] if 0 <= k < len(trades) else None


def _open_profit(c: Ctx, t: Any) -> float:
    return t.direction * (c.rt.bars.close[c.bar] - t.entry_price) * t.qty - t.entry_commission


# Pine field name → value for one trade.
FIELDS: dict[str, Any] = {
    "entry_price": lambda c, t: t.entry_price,
    "entry_time": lambda c, t: t.entry_time,
    "entry_bar_index": lambda c, t: t.entry_bar,
    "entry_id": lambda c, t: t.entry_id,
    "entry_comment": lambda c, t: t.entry_comment,
    "size": lambda c, t: t.direction * t.qty,
    "commission": lambda c, t: t.entry_commission + t.exit_commission,
    "max_runup": lambda c, t: max(0.0, t.direction * (t.best - t.entry_price) * t.qty),
    "max_drawdown": lambda c, t: max(0.0, -t.direction * (t.worst - t.entry_price) * t.qty),
}
CLOSED_ONLY: dict[str, Any] = {
    "exit_price": lambda c, t: t.exit_price,
    "exit_time": lambda c, t: t.exit_time,
    "exit_bar_index": lambda c, t: t.exit_bar,
    "exit_id": lambda c, t: t.exit_id,
    "exit_comment": lambda c, t: t.exit_comment,
    "profit": lambda c, t: t.pnl,
}


def _register(which: str, name: str, getter: Any) -> None:
    def fn(c: Ctx, trade_num: Any) -> Any:
        t = _trade(c, which, trade_num)
        return None if t is None else getter(c, t)

    builtin(f"strategy.{which}.{name}")(fn)


for _name, _get in FIELDS.items():
    _register("closedtrades", _name, _get)
    _register("opentrades", _name, _get)
for _name, _get in CLOSED_ONLY.items():
    _register("closedtrades", _name, _get)
_register("opentrades", "profit", _open_profit)
