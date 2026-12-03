"""`math.*` built-ins. All return na when any argument is na."""

import math as _m
from typing import Any

from app.features.scripts.pinelite.builtins import CONSTANTS, Ctx, builtin

CONSTANTS.update({"math.pi": _m.pi, "math.e": _m.e, "math.phi": (1 + 5**0.5) / 2, "math.rphi": 2 / (1 + 5**0.5)})


def _na(*values: Any) -> bool:
    return any(v is None for v in values)


@builtin("math.abs")
def abs_(c: Ctx, number: Any) -> Any:
    return None if number is None else abs(number)


@builtin("math.max")
def max_(c: Ctx, *numbers: Any) -> Any:
    return None if _na(*numbers) else max(numbers)


@builtin("math.min")
def min_(c: Ctx, *numbers: Any) -> Any:
    return None if _na(*numbers) else min(numbers)


@builtin("math.avg")
def avg(c: Ctx, *numbers: Any) -> Any:
    return None if _na(*numbers) or not numbers else sum(numbers) / len(numbers)


@builtin("math.round")
def round_(c: Ctx, number: Any, precision: Any = None) -> Any:
    if number is None:
        return None
    if precision is None:
        return int(_m.floor(number + 0.5))
    factor = 10 ** int(precision)
    return _m.floor(number * factor + 0.5) / factor


@builtin("math.floor")
def floor(c: Ctx, number: Any) -> Any:
    return None if number is None else int(_m.floor(number))


@builtin("math.ceil")
def ceil(c: Ctx, number: Any) -> Any:
    return None if number is None else int(_m.ceil(number))


@builtin("math.sqrt")
def sqrt(c: Ctx, number: Any) -> Any:
    return None if number is None or number < 0 else _m.sqrt(number)


@builtin("math.pow")
def pow_(c: Ctx, base: Any, exponent: Any) -> Any:
    if _na(base, exponent):
        return None
    try:
        return _m.pow(base, exponent)
    except (ValueError, OverflowError):
        return None


@builtin("math.log")
def log(c: Ctx, number: Any) -> Any:
    return None if number is None or number <= 0 else _m.log(number)


@builtin("math.log10")
def log10(c: Ctx, number: Any) -> Any:
    return None if number is None or number <= 0 else _m.log10(number)


@builtin("math.exp")
def exp(c: Ctx, number: Any) -> Any:
    try:
        return None if number is None else _m.exp(number)
    except OverflowError:
        return None


@builtin("math.sign")
def sign(c: Ctx, number: Any) -> Any:
    return None if number is None else (1.0 if number > 0 else -1.0 if number < 0 else 0.0)


@builtin("math.sum")
def sum_(c: Ctx, source: Any, length: Any) -> Any:
    n = int(length)
    buf = c.series("src", source)
    if len(buf) < n or any(v is None for v in buf[-n:]):
        return None
    return _m.fsum(buf[-n:])


@builtin("math.todegrees")
def todegrees(c: Ctx, radians: Any) -> Any:
    return None if radians is None else _m.degrees(radians)


@builtin("math.toradians")
def toradians(c: Ctx, degrees: Any) -> Any:
    return None if degrees is None else _m.radians(degrees)


for _name in ("sin", "cos", "tan", "asin", "acos", "atan"):
    def _make(fn: Any) -> Any:
        def trig(c: Ctx, angle: Any) -> Any:
            try:
                return None if angle is None else fn(angle)
            except ValueError:
                return None
        return trig
    builtin(f"math.{_name}")(_make(getattr(_m, _name)))
