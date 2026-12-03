"""Bar-by-bar interpreter.

The AST is compiled once into Python closures; the script body then runs once per bar.
Semantics follow Pine:
- every variable is a series; `x[n]` reads its value n bars ago;
- plain declarations re-run on each bar, `var` declarations initialise once and persist;
- `na` is `None` and propagates through arithmetic; comparisons with `na` are false;
- built-in and user functions keep separate state per call site (and per calling scope).
"""

import math
import time as _time
from bisect import bisect_left, bisect_right
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from app.features.scripts.pinelite import ast as A
from app.features.scripts.pinelite.builtins import BUILTINS, CONSTANTS, Ctx, SourceRef
from app.features.scripts.pinelite.errors import PineError
from app.features.scripts.pinelite.parser import parse
from app.features.scripts.pinelite.strategy import STRATEGY_VARS, Broker, infer_mintick

Fn = Callable[["Frame"], Any]

MAX_LOOP_ITERATIONS = 100_000
TIME_BUDGET_SECONDS = 10.0
SOURCE_NAMES = ("open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "hlcc4")
TF_PERIOD = {"1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120",
             "4h": "240", "1d": "D", "1w": "W"}
PINE_TF = {v: k for k, v in TF_PERIOD.items()} | {"1D": "1d", "1W": "1w", "1H": "1h", "4H": "4h"}
SECURITY_PARAMS = ("symbol", "timeframe", "expression", "gaps", "lookahead", "ignore_invalid_symbol",
                   "currency", "calc_bars_count")


class MissingSecurityData(Exception):
    """request.security() needs bars that were not supplied; the caller fetches them and re-runs."""

    def __init__(self, symbol: str, timeframe: str) -> None:
        super().__init__(f"{symbol} {timeframe}")
        self.symbol = symbol
        self.timeframe = timeframe


def normalize_timeframe(tf: Any, chart_tf: str) -> str:
    """Pine timeframe strings ("D", "60", "240", "W") or ours ("1d", "1h") → ours."""
    if tf is None or tf == "":
        return chart_tf
    text = str(tf).strip()
    from app.features.market.providers.base import TIMEFRAMES

    if text in TIMEFRAMES:
        return text
    found = PINE_TF.get(text) or PINE_TF.get(text.upper())
    if found is None:
        raise PineError(f"timeframe {text!r} is not supported in request.security "
                        f"(use one of {', '.join(sorted(set(PINE_TF)))})")
    return found


class _Break(Exception):
    pass


class _Continue(Exception):
    pass


class Var:
    __slots__ = ("persistent", "vals")

    def __init__(self, persistent: bool = False) -> None:
        self.persistent = persistent
        self.vals: list[Any] = []

    def get(self, i: int) -> Any:
        vals = self.vals
        if len(vals) > i:
            return vals[i]
        if self.persistent and vals:
            return vals[-1]
        return None

    def set(self, i: int, value: Any) -> None:
        vals = self.vals
        if len(vals) > i:
            vals[i] = value
            return
        fill = vals[-1] if (self.persistent and vals) else None
        while len(vals) < i:
            vals.append(fill)
        vals.append(value)

    def hist(self, i: int, n: int) -> Any:
        j = i - n
        return self.get(j) if j >= 0 else None


class Frame:
    __slots__ = ("parent", "scope", "vars")

    def __init__(self, scope: str, parent: "Frame | None" = None) -> None:
        self.vars: dict[str, Var] = {}
        self.parent = parent
        self.scope = scope

    def lookup(self, name: str) -> Var | None:
        frame: Frame | None = self
        while frame is not None:
            var = frame.vars.get(name)
            if var is not None:
                return var
            frame = frame.parent
        return None


@dataclass(slots=True)
class BarData:
    time: list[int]
    open: list[float]
    high: list[float]
    low: list[float]
    close: list[float]
    volume: list[float]


def _truthy(v: Any) -> bool:
    return bool(v) if v is not None else False


def _arith(op: str) -> Callable[[Any, Any], Any]:
    def add(a: Any, b: Any) -> Any:
        return None if a is None or b is None else a + b

    def sub(a: Any, b: Any) -> Any:
        return None if a is None or b is None else a - b

    def mul(a: Any, b: Any) -> Any:
        return None if a is None or b is None else a * b

    def div(a: Any, b: Any) -> Any:
        return None if a is None or b is None or b == 0 else a / b

    def mod(a: Any, b: Any) -> Any:
        return None if a is None or b is None or b == 0 else math.fmod(a, b)

    def cmp(fn: Callable[[Any, Any], bool]) -> Callable[[Any, Any], Any]:
        return lambda a, b: False if a is None or b is None else fn(a, b)

    return {
        "+": add, "-": sub, "*": mul, "/": div, "%": mod,
        "==": cmp(lambda a, b: a == b), "!=": cmp(lambda a, b: a != b),
        "<": cmp(lambda a, b: a < b), ">": cmp(lambda a, b: a > b),
        "<=": cmp(lambda a, b: a <= b), ">=": cmp(lambda a, b: a >= b),
    }[op]


class Runtime:
    def __init__(
        self,
        source: str,
        bars: BarData,
        *,
        inputs: dict[str, Any] | None = None,
        symbol: str = "",
        timeframe: str = "1h",
        last_bar_confirmed: bool = False,
        security: dict[tuple[str, str], "BarData"] | None = None,
        script: A.Script | None = None,
        compile_body: bool = True,
        strategy_overrides: dict[str, Any] | None = None,
        strategy_from: int | None = None,
    ) -> None:
        self.script = script if script is not None else parse(source)
        self.security_data = security if security is not None else {}
        self._security_state: dict[tuple[str, int], Any] = {}
        self.bars = bars
        self.n = len(bars.close)
        self.input_values = inputs or {}
        self.symbol = symbol
        self.timeframe = timeframe
        self.last_bar_confirmed = last_bar_confirmed
        self.bar = 0
        self.ctxs: dict[tuple[str, int], Ctx] = {}
        self.frames: dict[str, Frame] = {}
        self.node_hist: dict[tuple[str, int], Var] = {}
        self.functions = self.script.functions
        self.series = self._builtin_series()
        self.consts = self._dynamic_consts()
        self.globals = Frame("")
        self.warnings: list[str] = []
        # outputs, filled by builtins
        self.meta: dict[str, Any] = {"title": "Script", "shortTitle": None, "overlay": False,
                                     "precision": None, "kind": "indicator"}
        self.inputs: dict[str, dict[str, Any]] = {}
        self.plots: dict[str, dict[str, Any]] = {}
        self.hlines: dict[str, dict[str, Any]] = {}
        self.fills: dict[str, dict[str, Any]] = {}
        self.shapes: dict[str, dict[str, Any]] = {}
        self.bgcolors: dict[str, dict[str, Any]] = {}
        self.barcolors: list[Any] = [None] * self.n
        self.alertconditions: dict[str, dict[str, Any]] = {}
        self.alert_calls: list[dict[str, Any]] = []
        self.lines: dict[int, dict[str, Any]] = {}
        self.max_lines = 50
        self.boxes: dict[int, dict[str, Any]] = {}
        self.max_boxes = 50
        self.labels: dict[int, dict[str, Any]] = {}
        self.max_labels = 50
        self.next_object_id = 1
        # Set by strategy(): the broker emulator, tester overrides, and the first bar time to trade from.
        self.broker: Broker | None = None
        self.strategy_overrides = strategy_overrides
        self.strategy_from = strategy_from
        self.body = (
            [self._stmt(s) for s in self.script.body if not isinstance(s, A.FuncDef)] if compile_body else []
        )
        self._fn_bodies: dict[str, list[Fn]] = {
            name: [self._stmt(s) for s in fn.body] for name, fn in self.functions.items()
        }

    # ---- data --------------------------------------------------------------------------------

    def _builtin_series(self) -> dict[str, list[Any]]:
        b = self.bars
        o, h, lo, c, v = b.open, b.high, b.low, b.close, b.volume
        hl2 = [(x + y) / 2 for x, y in zip(h, lo, strict=True)]
        hlc3 = [(x + y + z) / 3 for x, y, z in zip(h, lo, c, strict=True)]
        ohlc4 = [(w + x + y + z) / 4 for w, x, y, z in zip(o, h, lo, c, strict=True)]
        hlcc4 = [(x + y + 2 * z) / 4 for x, y, z in zip(h, lo, c, strict=True)]
        tr: list[Any] = []
        obv: list[Any] = []
        for i in range(self.n):
            if i == 0:
                tr.append(None)
                obv.append(0.0)
                continue
            pc = c[i - 1]
            tr.append(max(h[i] - lo[i], abs(h[i] - pc), abs(lo[i] - pc)))
            obv.append(obv[-1] + (v[i] if c[i] > pc else -v[i] if c[i] < pc else 0.0))
        dts = [datetime.fromtimestamp(t / 1000, UTC) for t in b.time]
        vwap: list[Any] = []
        pv = vol = 0.0
        day = None
        for i, dt in enumerate(dts):
            if dt.date() != day:
                day, pv, vol = dt.date(), 0.0, 0.0
            pv += hlc3[i] * v[i]
            vol += v[i]
            vwap.append(pv / vol if vol else hlc3[i])
        return {
            "open": o, "high": h, "low": lo, "close": c, "volume": v, "time": b.time,
            "time_close": [t + self._tf_ms() for t in b.time],
            "hl2": hl2, "hlc3": hlc3, "ohlc4": ohlc4, "hlcc4": hlcc4,
            "bar_index": list(range(self.n)),
            "year": [d.year for d in dts], "month": [d.month for d in dts],
            "dayofmonth": [d.day for d in dts], "dayofweek": [(d.isoweekday() % 7) + 1 for d in dts],
            "hour": [d.hour for d in dts], "minute": [d.minute for d in dts],
            "ta.tr": tr, "ta.obv": obv, "ta.vwap": vwap,
        }

    def _tf_ms(self) -> int:
        from app.features.market.providers.base import TIMEFRAMES

        return TIMEFRAMES.get(self.timeframe, 3_600_000)

    def _dynamic_consts(self) -> dict[str, Any]:
        ticker = self.symbol.split(":", 1)[-1]
        period = TF_PERIOD.get(self.timeframe, self.timeframe)
        return {
            "syminfo.ticker": ticker, "syminfo.tickerid": self.symbol, "syminfo.prefix": self.symbol.split(":")[0],
            "syminfo.mintick": infer_mintick(self.bars.open, self.bars.high, self.bars.low, self.bars.close), "timeframe.period": period,
            "timeframe.isintraday": period.isdigit(), "timeframe.isdaily": period == "D",
            "timeframe.isweekly": period == "W", "timeframe.multiplier": int(period) if period.isdigit() else 1,
            "last_bar_index": self.n - 1,
        }

    # ---- execution ---------------------------------------------------------------------------

    def run(self) -> dict[str, Any]:
        started = _time.monotonic()
        for i in range(self.n):
            self.bar = i
            if self.broker is not None:
                self.broker.open_bar(i)
            for stmt in self.body:
                stmt(self.globals)
            if self.broker is not None:
                self.broker.close_bar(i)
            if i % 64 == 0 and _time.monotonic() - started > TIME_BUDGET_SECONDS:
                raise PineError(f"script took longer than {TIME_BUDGET_SECONDS:.0f}s")
        return self.result()

    def _strategy_var(self, name: str, n: int) -> Any:
        if self.broker is None:
            raise PineError(f"'{name}' needs a strategy() declaration instead of indicator()")
        return self.broker.history(name, n)

    def ctx(self, frame: Frame, node: A.Node) -> Ctx:
        key = (frame.scope, node.id)
        c = self.ctxs.get(key)
        if c is None:
            c = self.ctxs[key] = Ctx(self, f"{frame.scope}/{node.id}", node.id)
        return c

    def barstate(self, name: str) -> Any:
        last = self.bar == self.n - 1
        return {
            "barstate.isfirst": self.bar == 0,
            "barstate.islast": last,
            "barstate.isconfirmed": not last or self.last_bar_confirmed,
            "barstate.isrealtime": last and not self.last_bar_confirmed,
            "barstate.ishistory": not last,
            "barstate.isnew": True,
            "barstate.islastconfirmedhistory": self.bar == self.n - 2,
        }[name]

    # ---- compile: statements ---------------------------------------------------------------

    def _stmt(self, node: A.Node) -> Fn:
        if isinstance(node, A.ExprStmt):
            return self._expr(node.expr)
        if isinstance(node, A.Decl):
            return self._decl(node)
        if isinstance(node, A.TupleDecl):
            return self._tuple_decl(node)
        if isinstance(node, A.Assign):
            return self._assign(node)
        if isinstance(node, A.IfExpr | A.SwitchExpr):
            return self._expr(node)
        if isinstance(node, A.ForLoop):
            return self._for(node)
        if isinstance(node, A.WhileLoop):
            return self._while(node)
        if isinstance(node, A.Break):
            def brk(_f: Frame) -> Any:
                raise _Break
            return brk
        if isinstance(node, A.Continue):
            def cont(_f: Frame) -> Any:
                raise _Continue
            return cont
        if isinstance(node, A.FuncDef):
            raise PineError("functions must be declared at the top level", node.line, node.col)
        raise PineError(f"unsupported statement {type(node).__name__}", node.line, node.col)

    def _block(self, stmts: list[A.Node]) -> Callable[[Frame], Any]:
        fns = [self._stmt(s) for s in stmts]

        def run(frame: Frame) -> Any:
            value = None
            for fn in fns:
                value = fn(frame)
            return value

        return run

    def _decl(self, node: A.Decl) -> Fn:
        value_fn = self._expr(node.value)
        name, persistent = node.name, node.persistent

        def decl(frame: Frame) -> Any:
            var = frame.vars.get(name)
            if var is None:
                var = frame.vars[name] = Var(persistent)
            elif persistent and var.vals:
                return var.get(self.bar)
            value = value_fn(frame)
            if isinstance(value, tuple):
                raise PineError("use [a, b] = ... to unpack a tuple", node.line, node.col)
            var.set(self.bar, value)
            return value

        return decl

    def _tuple_decl(self, node: A.TupleDecl) -> Fn:
        value_fn = self._expr(node.value)
        names = node.names

        def decl(frame: Frame) -> Any:
            values = value_fn(frame)
            if isinstance(values, list):  # `[a, b]` returned from a user function
                values = tuple(values)
            if not isinstance(values, tuple) or len(values) != len(names):
                raise PineError(f"expected {len(names)} values to unpack", node.line, node.col)
            for name, value in zip(names, values, strict=True):
                var = frame.vars.get(name)
                if var is None:
                    var = frame.vars[name] = Var()
                var.set(self.bar, value)
            return values

        return decl

    def _assign(self, node: A.Assign) -> Fn:
        value_fn = self._expr(node.value)
        name = node.name
        op = None if node.op == ":=" else _arith(node.op[0])

        def assign(frame: Frame) -> Any:
            var = frame.lookup(name)
            if var is None:
                raise PineError(f"'{name}' must be declared with '=' before ':='", node.line, node.col)
            value = value_fn(frame)
            if op is not None:
                value = op(var.get(self.bar), value)
            var.set(self.bar, value)
            return value

        return assign

    def _for(self, node: A.ForLoop) -> Fn:
        start_fn, end_fn = self._expr(node.start), self._expr(node.end)
        step_fn = self._expr(node.step) if node.step is not None else None
        body = self._block(node.body)
        name = node.var

        def loop(frame: Frame) -> Any:
            start, end = start_fn(frame), end_fn(frame)
            if start is None or end is None:
                return None
            step = step_fn(frame) if step_fn else (1 if end >= start else -1)
            if not step:
                raise PineError("for loop step cannot be 0", node.line, node.col)
            step = abs(step) if end >= start else -abs(step)
            var = frame.vars.get(name) or frame.vars.setdefault(name, Var())
            i, count, value = start, 0, None
            while (i <= end) if step > 0 else (i >= end):
                count += 1
                if count > MAX_LOOP_ITERATIONS:
                    raise PineError("loop exceeded the iteration limit", node.line, node.col)
                var.set(self.bar, i)
                try:
                    value = body(frame)
                except _Break:
                    break
                except _Continue:
                    pass
                i += step
            return value

        return loop

    def _while(self, node: A.WhileLoop) -> Fn:
        cond_fn = self._expr(node.cond)
        body = self._block(node.body)

        def loop(frame: Frame) -> Any:
            count, value = 0, None
            while _truthy(cond_fn(frame)):
                count += 1
                if count > MAX_LOOP_ITERATIONS:
                    raise PineError("loop exceeded the iteration limit", node.line, node.col)
                try:
                    value = body(frame)
                except _Break:
                    break
                except _Continue:
                    pass
            return value

        return loop

    # ---- compile: expressions --------------------------------------------------------------

    def _expr(self, node: A.Node) -> Fn:
        if isinstance(node, A.Literal):
            value = node.value
            return lambda _f: value
        if isinstance(node, A.Name):
            return self._name(node)
        if isinstance(node, A.ArrayLit):
            items = [self._expr(i) for i in node.items]
            return lambda f: [fn(f) for fn in items]
        if isinstance(node, A.Unary):
            operand = self._expr(node.operand)
            if node.op == "not":
                return lambda f: not _truthy(operand(f))
            if node.op == "-":
                return lambda f: None if (v := operand(f)) is None else -v
            return operand
        if isinstance(node, A.Binary):
            left, right = self._expr(node.left), self._expr(node.right)
            if node.op == "and":
                return lambda f: _truthy(left(f)) and _truthy(right(f))
            if node.op == "or":
                return lambda f: _truthy(left(f)) or _truthy(right(f))
            op = _arith(node.op)

            def binary(f: Frame) -> Any:
                try:
                    return op(left(f), right(f))
                except TypeError as exc:
                    raise PineError(f"invalid operands for '{node.op}'", node.line, node.col) from exc

            return binary
        if isinstance(node, A.Ternary):
            cond, then, other = self._expr(node.cond), self._expr(node.then), self._expr(node.other)
            return lambda f: then(f) if _truthy(cond(f)) else other(f)
        if isinstance(node, A.Index):
            return self._index(node)
        if isinstance(node, A.Call):
            return self._call(node)
        if isinstance(node, A.IfExpr):
            branches = [(self._expr(c) if c is not None else None, self._block(b)) for c, b in node.branches]

            def if_expr(f: Frame) -> Any:
                for cond, body in branches:
                    if cond is None or _truthy(cond(f)):
                        return body(f)
                return None

            return if_expr
        if isinstance(node, A.SwitchExpr):
            subject = self._expr(node.subject) if node.subject is not None else None
            cases = [(self._expr(m) if m is not None else None, self._block(b)) for m, b in node.cases]

            def switch(f: Frame) -> Any:
                value = subject(f) if subject else None
                for match, body in cases:
                    if match is None:
                        return body(f)
                    m = match(f)
                    if (subject is not None and m == value and m is not None) or (subject is None and _truthy(m)):
                        return body(f)
                return None

            return switch
        raise PineError(f"unsupported expression {type(node).__name__}", node.line, node.col)

    def _name(self, node: A.Name) -> Fn:
        name = node.name
        series = self.series.get(name)
        const = CONSTANTS.get(name, self.consts.get(name, _MISSING))
        is_barstate = name.startswith("barstate.")
        is_strategy = name in STRATEGY_VARS

        def lookup(f: Frame) -> Any:
            var = f.lookup(name)
            if var is not None:
                return var.get(self.bar)
            if series is not None:
                return series[self.bar]
            if is_strategy:
                return self._strategy_var(name, 0)
            if const is not _MISSING:
                return const
            if is_barstate:
                return self.barstate(name)
            if name == "na":
                return None
            if name in BUILTINS or name in self.functions:
                raise PineError(f"'{name}' is a function; call it with ()", node.line, node.col)
            raise PineError(f"undeclared identifier '{name}'", node.line, node.col)

        return lookup

    def _index(self, node: A.Index) -> Fn:
        offset_fn = self._expr(node.offset)
        target = node.target
        if isinstance(target, A.Name):
            name = target.name
            series = self.series.get(name)
            target_fn = self._name(target)

            def index_name(f: Frame) -> Any:
                n = offset_fn(f)
                if n is None:
                    return None
                n = int(n)
                if n < 0:
                    raise PineError("history offset cannot be negative", node.line, node.col)
                var = f.lookup(name)
                if var is not None:
                    return var.hist(self.bar, n)
                if series is not None:
                    j = self.bar - n
                    return series[j] if j >= 0 else None
                if name in STRATEGY_VARS:
                    return self._strategy_var(name, n)
                target_fn(f)  # raises a helpful error for unknown names
                return None

            return index_name

        target_fn = self._expr(target)

        def index_expr(f: Frame) -> Any:
            key = (f.scope, node.id)
            hist = self.node_hist.get(key)
            if hist is None:
                hist = self.node_hist[key] = Var()
            hist.set(self.bar, target_fn(f))
            n = offset_fn(f)
            return None if n is None else hist.hist(self.bar, int(n))

        return index_expr

    def _call(self, node: A.Call) -> Fn:
        name = node.callee
        if name in self.functions:
            return self._user_call(node)
        if name == "request.security":
            return self._security(node)
        fn = BUILTINS.get(name)
        if fn is None:
            if name.split(".")[0] in ("line", "table", "linefill", "array", "matrix", "map", "request", "polyline"):
                raise PineError(f"'{name}' is not supported yet", node.line, node.col)
            raise PineError(f"unknown function '{name}'", node.line, node.col)
        args = [self._source_aware(name, a, i) for i, a in enumerate(node.args)]
        kwargs = {k: self._source_aware(name, v, k) for k, v in node.kwargs.items()}

        def call(f: Frame) -> Any:
            c = self.ctx(f, node)
            try:
                return fn(c, *[a(f) for a in args], **{k: v(f) for k, v in kwargs.items()})
            except PineError as exc:
                if not exc.line:
                    exc.line, exc.col = node.line, node.col
                raise
            except TypeError as exc:
                raise PineError(f"bad arguments for {name}(): {exc}", node.line, node.col) from exc

        return call

    def _source_aware(self, callee: str, arg: A.Node, position: int | str) -> Fn:
        """`input.source(close)` needs the *name* of the series, not its value."""
        if callee in ("input.source", "input") and position in (0, "defval") and isinstance(arg, A.Name) \
                and arg.name in SOURCE_NAMES:
            ref = SourceRef(arg.name)
            return lambda _f: ref
        return self._expr(arg)

    def _user_call(self, node: A.Call) -> Fn:
        fn_def = self.functions[node.callee]
        params = fn_def.params
        if len(node.args) > len(params):
            raise PineError(f"{node.callee}() takes {len(params)} arguments", node.line, node.col)
        names = [p for p, _ in params]
        for k in node.kwargs:
            if k not in names:
                raise PineError(f"{node.callee}() has no parameter '{k}'", node.line, node.col)
        args = [self._expr(a) for a in node.args]
        kwargs = {k: self._expr(v) for k, v in node.kwargs.items()}
        defaults = {p: self._expr(d) for p, d in params if d is not None}
        body_name = node.callee

        def call(f: Frame) -> Any:
            scope = f"{f.scope}/{node.id}"
            frame = self.frames.get(scope)
            if frame is None:
                frame = self.frames[scope] = Frame(scope, self.globals)
            values: dict[str, Any] = {}
            for i, pname in enumerate(names):
                if i < len(args):
                    values[pname] = args[i](f)
                elif pname in kwargs:
                    values[pname] = kwargs[pname](f)
                elif pname in defaults:
                    values[pname] = defaults[pname](f)
                else:
                    raise PineError(f"{body_name}() missing argument '{pname}'", node.line, node.col)
            for pname, value in values.items():
                var = frame.vars.get(pname) or frame.vars.setdefault(pname, Var())
                var.set(self.bar, value)
            result = None
            for stmt in self._fn_bodies[body_name]:
                result = stmt(frame)
            return result

        return call

    # ---- request.security ----------------------------------------------------------------------

    def _security(self, node: A.Call) -> Fn:
        """Evaluate `expression` bar by bar on another timeframe/symbol, then map it onto chart bars.

        The expression runs in a child runtime over the requested bars. Built-in series and ta.*
        follow that timeframe; script variables it reads keep the value they had when the call was
        first reached (inputs and constants, which is what request.security is normally given).
        """
        if len(node.args) > len(SECURITY_PARAMS):
            raise PineError("too many arguments for request.security()", node.line, node.col)
        bound: dict[str, A.Node] = dict(zip(SECURITY_PARAMS, node.args, strict=False))
        for key, value in node.kwargs.items():
            if key not in SECURITY_PARAMS:
                raise PineError(f"request.security() has no parameter '{key}'", node.line, node.col)
            bound[key] = value
        for required in ("symbol", "timeframe", "expression"):
            if required not in bound:
                raise PineError(f"request.security() missing '{required}'", node.line, node.col)
        sym_fn = self._expr(bound["symbol"])
        tf_fn = self._expr(bound["timeframe"])
        gaps_fn = self._expr(bound["gaps"]) if "gaps" in bound else None
        look_fn = self._expr(bound["lookahead"]) if "lookahead" in bound else None
        expr_node = bound["expression"]

        def call(f: Frame) -> Any:
            key = (f.scope, node.id)
            state = self._security_state.get(key)
            if state is None:
                symbol = sym_fn(f) or self.symbol
                tf = normalize_timeframe(tf_fn(f), self.timeframe)
                if self._ms_of(tf) < self._tf_ms():
                    raise PineError(f"request.security on a lower timeframe ({tf}) than the chart "
                                    f"({self.timeframe}) is not supported", node.line, node.col)
                lookahead = look_fn(f) in (True, "lookahead_on") if look_fn else False
                gaps = gaps_fn(f) in (True, "gaps_on") if gaps_fn else False
                times, values = self._security_series(str(symbol), tf, expr_node, f)
                state = self._security_state[key] = {
                    "times": times, "values": values, "tf_ms": self._ms_of(tf),
                    "lookahead": lookahead, "gaps": gaps, "last": None,
                }
            return self._security_value(state)

        return call

    @staticmethod
    def _ms_of(tf: str) -> int:
        from app.features.market.providers.base import TIMEFRAMES

        return TIMEFRAMES[tf]

    def _security_series(self, symbol: str, tf: str, expr_node: A.Node, f: Frame) -> tuple[list[int], list[Any]]:
        if (symbol, tf) == (self.symbol, self.timeframe):
            bars = self.bars
        else:
            found = self.security_data.get((symbol, tf))
            if found is None:
                raise MissingSecurityData(symbol, tf)
            bars = found
        child = Runtime("", bars, inputs=self.input_values, symbol=symbol, timeframe=tf,
                        last_bar_confirmed=self.last_bar_confirmed, security=self.security_data,
                        script=self.script, compile_body=False)
        # Script variables visible here, frozen at their current value.
        snapshot = Frame("")
        chain: list[Frame] = []
        frame: Frame | None = f
        while frame is not None:
            chain.append(frame)
            frame = frame.parent
        for fr in reversed(chain):  # inner scopes override outer ones
            for name, var in fr.vars.items():
                frozen = Var(persistent=True)
                frozen.vals = [var.get(self.bar)]
                snapshot.vars[name] = frozen
        child.globals = Frame("", snapshot)
        fn = child._expr(expr_node)
        values: list[Any] = []
        for j in range(child.n):
            child.bar = j
            value = fn(child.globals)
            values.append(tuple(value) if isinstance(value, list) else value)
        self.warnings.extend(w for w in child.warnings if w not in self.warnings)
        return bars.time, values

    def _security_value(self, state: dict[str, Any]) -> Any:
        times: list[int] = state["times"]
        t = self.series["time"][self.bar]
        j = bisect_right(times, t) - 1  # the requested bar that contains this chart bar
        # Without lookahead a bar's value is only known once it has closed.
        if j >= 0 and not state["lookahead"] and t + self._tf_ms() < times[j] + state["tf_ms"]:
            j -= 1
        repeat = state["gaps"] and state["last"] == j  # gaps_on: na until a new value arrives
        value = None if j < 0 or repeat else state["values"][j]
        if j >= 0:
            state["last"] = j
        if value is None and state["values"] and isinstance(state["values"][-1], tuple):
            return tuple(None for _ in state["values"][-1])
        return value

    # ---- output ------------------------------------------------------------------------------

    def _label_out(self, lb: dict[str, Any]) -> dict[str, Any] | None:
        """yloc.abovebar/belowbar pin the label to the bar's high/low instead of its y."""
        y = lb["y"]
        if lb["yloc"] in ("abovebar", "belowbar"):
            i = lb["x"] if lb["xloc"] == "bar_index" else None
            if lb["xloc"] == "bar_time" and lb["t"] is not None:
                i = bisect_left(self.series["time"], lb["t"])
            if i is not None and 0 <= int(i) < self.n:
                y = self.series["high" if lb["yloc"] == "abovebar" else "low"][int(i)]
        if lb["t"] is None or y is None:
            return None
        return {"id": lb["id"], "t": lb["t"], "y": y, "text": str(lb["text"]), "color": lb["color"],
                "style": lb["style"], "textColor": lb["textcolor"], "size": lb["size"],
                "textAlign": lb["textalign"], "yloc": lb["yloc"], "tooltip": lb["tooltip"]}

    def result(self) -> dict[str, Any]:
        def compact_colors(entry: dict[str, Any]) -> dict[str, Any]:
            colors = entry.pop("colors", None)
            if colors is not None:
                distinct = {c for c in colors if c is not None}
                if len(distinct) <= 1:
                    entry["color"] = entry.get("color") or (next(iter(distinct)) if distinct else None)
                else:
                    entry["colors"] = colors
            return entry

        return {
            "meta": self.meta,
            "inputs": list(self.inputs.values()),
            "plots": [compact_colors(dict(p)) for p in self.plots.values()],
            "hlines": list(self.hlines.values()),
            "fills": [compact_colors(dict(f)) for f in self.fills.values()],
            "shapes": list(self.shapes.values()),
            "bgcolors": [b for b in self.bgcolors.values() if any(c is not None for c in b["colors"])],
            "barcolors": self.barcolors if any(c is not None for c in self.barcolors) else None,
            "alertconditions": list(self.alertconditions.values()),
            "alerts": self.alert_calls,
            "lines": [
                {k: ln[k] for k in ("id", "t1", "y1", "t2", "y2", "extend", "color", "style", "width")}
                for ln in self.lines.values()
                if None not in (ln["t1"], ln["t2"], ln["y1"], ln["y2"])
            ],
            "boxes": [
                {"id": b["id"], "t1": b["t1"], "t2": b["t2"], "top": b["top"], "bottom": b["bottom"],
                 "borderColor": b["border_color"], "borderWidth": b["border_width"], "borderStyle": b["border_style"],
                 "bgcolor": b["bgcolor"], "extend": b["extend"], "text": str(b["text"] or ""),
                 "textColor": b["text_color"], "textSize": b["text_size"], "textHalign": b["text_halign"],
                 "textValign": b["text_valign"]}
                for b in self.boxes.values()
                if None not in (b["t1"], b["t2"], b["top"], b["bottom"])
            ],
            "labels": [lb for lb in (self._label_out(lb) for lb in self.labels.values()) if lb is not None],
            "warnings": self.warnings,
            "strategy": self.broker.report() if self.broker is not None else None,
        }


_MISSING = object()


def run_script(
    source: str,
    bars: BarData,
    *,
    inputs: dict[str, Any] | None = None,
    symbol: str = "",
    timeframe: str = "1h",
    last_bar_confirmed: bool = False,
    security: dict[tuple[str, str], BarData] | None = None,
    strategy_overrides: dict[str, Any] | None = None,
    strategy_from: int | None = None,
) -> dict[str, Any]:
    rt = Runtime(source, bars, inputs=inputs, symbol=symbol, timeframe=timeframe,
                 last_bar_confirmed=last_bar_confirmed, security=security,
                 strategy_overrides=strategy_overrides, strategy_from=strategy_from)
    return rt.run()


def inspect_script(source: str) -> dict[str, Any]:
    """Parse only (syntax check). Raises PineError."""
    script = parse(source)
    return {"functions": sorted(script.functions)}
