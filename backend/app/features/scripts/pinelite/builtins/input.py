"""`input.*`: user-editable parameters. Overrides arrive keyed by input id (or by title)."""

from typing import Any

from app.features.scripts.pinelite.builtins import Ctx, SourceRef, builtin
from app.features.scripts.pinelite.errors import PineError

SOURCES = ("open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "hlcc4")


def _coerce(kind: str, value: Any, spec: dict[str, Any]) -> Any:
    try:
        if kind == "int":
            value = int(value)
        elif kind == "float":
            value = float(value)
        elif kind == "bool":
            value = value if isinstance(value, bool) else str(value).lower() in ("true", "1", "yes", "on")
        elif kind in ("string", "color", "source", "timeframe"):
            value = str(value)
    except (TypeError, ValueError):
        return spec["defval"]
    if kind in ("int", "float"):
        if spec.get("minval") is not None:
            value = max(value, spec["minval"])
        if spec.get("maxval") is not None:
            value = min(value, spec["maxval"])
    if spec.get("options") and value not in spec["options"]:
        return spec["defval"]
    if kind == "source" and value not in SOURCES:
        return spec["defval"]
    return value


def _input(c: Ctx, kind: str, defval: Any, title: Any, **extra: Any) -> Any:
    rt = c.rt
    spec = rt.inputs.get(c.key)
    if spec is None:
        if kind == "source":
            defval = defval.name if isinstance(defval, SourceRef) else "close"
        spec = {"id": f"in{c.node_id}", "type": kind, "title": title or f"Input {len(rt.inputs) + 1}",
                "defval": defval, **{k: v for k, v in extra.items() if v is not None}}
        override = rt.input_values.get(spec["id"], rt.input_values.get(spec["title"], defval))
        spec["value"] = _coerce(kind, override, spec)
        rt.inputs[c.key] = spec
    value = spec["value"]
    if kind == "source":
        return rt.series[value][rt.bar]
    return value


@builtin("input.int")
def input_int(c: Ctx, defval: Any, title: Any = None, minval: Any = None, maxval: Any = None, step: Any = None,
              tooltip: Any = None, inline: Any = None, group: Any = None, confirm: Any = False,
              options: Any = None, display: Any = None) -> Any:
    return _input(c, "int", defval, title, minval=minval, maxval=maxval, step=step, options=options,
                  group=group, tooltip=tooltip)


@builtin("input.float", "input.price")
def input_float(c: Ctx, defval: Any, title: Any = None, minval: Any = None, maxval: Any = None, step: Any = None,
                tooltip: Any = None, inline: Any = None, group: Any = None, confirm: Any = False,
                options: Any = None, display: Any = None) -> Any:
    return _input(c, "float", defval, title, minval=minval, maxval=maxval, step=step, options=options,
                  group=group, tooltip=tooltip)


@builtin("input.bool")
def input_bool(c: Ctx, defval: Any, title: Any = None, tooltip: Any = None, inline: Any = None,
               group: Any = None, confirm: Any = False, display: Any = None) -> Any:
    return _input(c, "bool", bool(defval), title, group=group, tooltip=tooltip)


@builtin("input.string", "input.text_area", "input.session", "input.symbol")
def input_string(c: Ctx, defval: Any, title: Any = None, options: Any = None, tooltip: Any = None,
                 inline: Any = None, group: Any = None, confirm: Any = False, display: Any = None) -> Any:
    return _input(c, "string", defval, title, options=options, group=group, tooltip=tooltip)


@builtin("input.timeframe")
def input_timeframe(c: Ctx, defval: Any, title: Any = None, options: Any = None, tooltip: Any = None,
                    inline: Any = None, group: Any = None, confirm: Any = False, display: Any = None) -> Any:
    return _input(c, "timeframe", defval, title, options=options, group=group, tooltip=tooltip)


@builtin("input.color")
def input_color(c: Ctx, defval: Any, title: Any = None, tooltip: Any = None, inline: Any = None,
                group: Any = None, confirm: Any = False, display: Any = None) -> Any:
    return _input(c, "color", defval, title, group=group, tooltip=tooltip)


@builtin("input.source")
def input_source(c: Ctx, defval: Any, title: Any = None, tooltip: Any = None, inline: Any = None,
                 group: Any = None, display: Any = None, confirm: Any = False) -> Any:
    if not isinstance(defval, SourceRef):
        raise PineError("input.source() needs a price series such as close or hl2")
    return _input(c, "source", defval, title, options=list(SOURCES), group=group, tooltip=tooltip)


@builtin("input")
def input_generic(c: Ctx, defval: Any, title: Any = None, **kwargs: Any) -> Any:
    if isinstance(defval, SourceRef):
        return input_source(c, defval, title)
    if isinstance(defval, bool):
        return input_bool(c, defval, title)
    if isinstance(defval, int):
        return input_int(c, defval, title, kwargs.get("minval"), kwargs.get("maxval"), kwargs.get("step"))
    if isinstance(defval, float):
        return input_float(c, defval, title, kwargs.get("minval"), kwargs.get("maxval"), kwargs.get("step"))
    if isinstance(defval, str) and defval.startswith("#"):
        return input_color(c, defval, title)
    return input_string(c, defval, title, kwargs.get("options"))
